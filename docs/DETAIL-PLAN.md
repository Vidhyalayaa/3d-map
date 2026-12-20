# DETAIL PASS — Plan (2026-11-30)

User directive (2026-11-30): *"make everything real and details one by one"*. This document
starts a cross-cutting detail series for the Mahendranagar 3D map: push every element of the
scene to the maximum realistic detail this engine allows, **one element at a time**, each round
verified and pushed as its own commit. Round 1 (buildings & facades) is built with this plan;
Rounds 2–5 follow one by one.

## Engine honesty (binding, restated)

This is a stylized Three.js map inside a fixed performance budget. **Photo-true per-building
facades and realistic human faces are beyond reach.** "Real" in this series means: maximum
data-driven detail — real footprints, positions, heights (heuristic where the data has none),
roof shapes and colours from the data, individually varied per building/plot by deterministic
hash (never one generic design repeated), and character verified against real Mahendranagar
imagery (MAH verification notes + Google Earth catalogue). Parametric placements (a balcony
here, a tank there) are flagged as parametric in each round's QC note. Nothing is invented:
no readable fake text, no storeys beyond data, no household details.

## Budget — measured, not assumed

Demo bench (`?demo&bench`, 800×800 m, 1,141 buildings), measured 2026-11-30 on this VM:

| Metric | Measured (before) | Budget |
|---|---|---|
| Draw calls | **35** | ≤ 40 |
| Triangles (rendered, one frame) | **293,459 – 294,735** (two runs) | ≤ 300,000 |
| buildMs | 3,659–3,743 | 1,500 (pre-existing SwiftShader/VM artefact) |
| mainThreadMaxMs | 88–92 | 60 (pre-existing SwiftShader/VM artefact) |

The recorded MAH-013 figure (265,331 tris) does not reproduce on this VM today; the two fresh
runs agree with each other (±1.3k from animated people/traffic). **Real headroom is only
~5–7k rendered triangles and ~5 draw calls.** The bench script's CI gate is budget × 1.2, but
this series holds the strict ≤300k line.

Unculled geometry audit (buildCity output, same demo): 554,911 tris total. Biggest consumers:

| Mesh | Tris (unculled) | Instances | Notes |
|---|---|---|---|
| `detail-boxes` | 113,868 | 9,489 | Shared unit-box instancing for ALL facade detail (parapets 3,048, balconies 2,880, canopies+steps 2,370, …) |
| `crowns` | 75,852 | 2,107 | Tree crowns, 36 tris each |
| `detail-power-poles-bazaar` | 45,474 | 429 | 106 tris/pole — Round 5 optimization candidate |
| `detail-parked-cars` | 22,380 | 746 | 30 tris each |
| `detail-dustbins` | 18,536 | 331 | 56 tris each |
| `buildings` (exact) | 13,540 | 1 | Demo is exact-only (≤2,500 buildings); streamed world uses prototypes |
| `detail-black-tanks` | 12,128 | 379 | 32 tris each (8-sided cylinder) |
| `detail-walls-bazaar` + `detail-walls` | 25,080 | 2,090 | Compound walls + coping |

### How detail fits (strategy for all rounds)

1. **Shader first (zero triangles).** Both building shaders (stylised Lambert in
   `buildings.ts`, PBR in `realistic.ts`) already draw windows from world position. Facade
   richness — frames, grills, doors, brick joints, peeling paint, per-building variation —
   goes in the shader wherever possible. This is the only way to add detail city-wide
   without touching the triangle budget.
2. **Merged/instanced geometry only.** New 3D detail rides in existing instanced meshes
   (`detail-boxes`, tanks, walls…) or at most one new instanced mesh per round (draw calls
   35/40). No per-building meshes.
3. **Density trims to fund additions.** Round 1 trims rooftop geometry segment counts
   (tanks/dishes) to pay for new house-frontage geometry. Later rounds should do the same
   (power poles at 106 tris are the biggest single trim candidate).
4. **Hard caps + hash gates.** Every new placement is deterministic (building-id hash),
   data-gated (archetype/roof/road proximity), and capped, so counts are testable and
   earlier areas' derivations never shift.

## Audit — current vs target per element

### Buildings & facades (Round 1 — this round)

**Now:** Two procedural shaders (stylised + real) draw window grids from world position:
fixed 3.2×3.3 m cells for every building; stylised has plain glass rectangles (recess/sill/
grime, crude dark doorway, no frames, no grills, brick = colour mix only); real mode has
framed windows, brick joints, shopfront ground floors on *every* building, AC boxes. Geometry
detail (`details.ts`): balconies, AC units, shopfronts (awning/signboard/shutter/display
window), canopies+steps, parapets, rooftop huts/tanks/panels/antennas/dishes — **but only for
`tube`/`shophouse` archetypes** (plus civic hardware in MAH-004/005 zones). `villa` (258 of
1,825 snapshot buildings) and most `generic` houses get **no street-level geometry at all**.
Colours come from Mahendranagar palettes in `data/buildings.ts` (plaster whites/creams,
exposed brick, blue tin dominant) — good. Per-building paint jitter exists only inside
MAH-001/002/004/005 bands (shader adds mild variance everywhere).

**Missing vs verified character:** window grills; window frames (stylised); per-building
window size/placement variety; real doors (framed, panelled); house porches/veranda pillars
(catalogue: veranda pillars, tiled overhangs); balconies on detached 2-storey houses
(Street View verified, west block); lattice balcony railings painted blue/green/white
(catalogue); external staircases (catalogue, bazaar); potted plants on balconies
(catalogue); peeling paint; weathered black-grey flat roofs (catalogue: very common);
downpipes on houses (now bazaar/civic only).

**Round 1 targets:** see "Round 1 build" below.

### Roofs (Round 1, with facades)

**Now:** Flat caps + parapets (tube/generic-small only); gabled/hipped/pyramidal/dome/pagoda
geometry in `roofs.ts`; corrugated wave + rust in both shaders (real also has clay tiles +
sheet seams); flat-roof stains. Rooftop clutter via `details.rooftop()` (stair hut, black/
stainless tanks, solar panel/heater, antenna, dish, clotheslines in bazaar).

**Missing:** ridge caps on pitched roofs; parapets/rooftop on more archetypes; weathered
black-grey flat-roof variant; sheet seams in stylised shader.

### Roads & lanes (Round 2)

**Now:** Ribbon geometry with kerbs (black-white stripe shader), wear/cracks/pothole patches
in bands, zebra crossings, speed breakers, manholes, markings mesh, dirt shoulders via
ground tone patch; widths from data (EST where imagery-derived).

**Targets:** lane-level realism — dirt/gravel lane surfaces from `surface` tags where present,
open drains along residential lanes (verified character; unverified network — parametric,
flagged), culvert slabs at lane crossings, footpath slabs/overgrowth edges, road-edge gravel
already partial, puddle/damp darkening in real mode, junction aprons. Verify per-lane widths
stay data-governed.

### Vegetation & ground (Round 3)

**Now:** Two crown shapes (plain + mango, 35% mango), slim row near Eye Marg, trunks, bushes,
grass patches, flower dots, leaf litter, rocks, riverbank boulders; ground tone shader
(soil/dust variation), park greens.

**Targets:** crown variety (neem/peepal silhouettes), plot-tree density matched to verified
blocks (west denser than south — already data-driven via OSM trees; add garden shrubs inside
walled plots where data allows), soil/gravel plot surfaces, drainage-aware ground darkening,
grass texture variation in real mode. Keep crown cost ≤36 tris/tree.

### People & vehicles (Round 4)

**Now:** GLB character models (9 variants) with clothing tints, walkers/idlers with
hour profiles; vehicles moto/car/bus/truck/bicycle/tempu with riders, parked cars/bikes,
vendor carts. User rule: people stay as real humans as far as the engine allows (proportions,
skin tones, varied clothing, feet on ground).

**Targets:** clothing colour variety per person (already tinted — widen palette to local
everyday wear), cyclist posture, tempu/bus interior hints, parked-vehicle variety (scooters
vs motorcycles), crowd density matched to verified activity (no exaggerated traffic).
Realistic faces remain beyond the engine — recorded, not claimed.

### Street furniture, materials & lighting (Round 5)

**Now:** Power poles + tangled wires (powerDetails), lamps + night pools, benches, dustbins,
billboards, bus shelters, hand pumps (kept per user rule), gates/walls, transformers;
sun/sky/time-of-day, night lit windows, mono/real/pixel modes.

**Targets:** pole geometry trim (106→~40 tris) to fund wire sag variety + service drops to
houses; meter boxes on house fronts (exists for shops); lamp variety (double-arm verified);
material weathering pass on walls/furniture (rust, dust) via shared patches; shadow/AO
consistency check across modes.

## Round 1 build — Buildings & Facades (this round)

All changes additive/append-last in the shared detail systems. No MAH zone module, no
`hospital.ts`/`park.ts`/`explore.ts` touched. Hand pumps untouched.

### 1a. Archetype-aware seed (enables data-driven facades in shader)

`aSeed` currently packs height-source (2 bits) + material (2 bits) + random fraction.
Round 1 extends the integer code with the building archetype (×16), decoded in both shaders
(`mat = mod(floor(code/4),4)`, `arch = floor(code/16)`). The random fraction is unchanged, so
existing hash patterns (lit windows, paint variance) are preserved. This lets the shaders
treat houses, shops, civic and industrial buildings differently instead of one generic facade.

### 1b. Shader facade upgrades (both building shaders, zero triangles)

- **Per-building window grid**: cell width 2.7–4.0 m and window proportions vary by building
  seed; window presence per cell hash-varied (some blank wall cells).
- **Window frames**: frame border around glass; frame colour per building (white / dark wood
  brown / grey — catalogue: dark wood windows).
- **Window grills**: iron bars (verticals + mid-rail) over glass on a hash-chosen subset of
  windows/buildings; never on glass curtain walls.
- **Doors**: framed, panelled door with lintel at ground floor (stylised); in real mode the
  ground floor becomes archetype-aware — tube/shophouse keep shopfronts/shutters, houses
  (villa/generic/tube-residential mix by hash) get door + windows, industrial gets a wide
  shutter door and few windows, civic gets taller openings.
- **Brick joints** in the stylised shader (real mode already has them).
- **Peeling paint**: noise patches where paint has failed to plaster grey (a hint of brick on
  some), intensity per building.
- **Flat-roof weathered variant**: per-building mix toward weathered black-grey (catalogue:
  very common) in both shaders; sheet seams added to stylised pitched roofs.

### 1c. Geometry upgrades (merged into existing instanced meshes)

- **Detached-house frontage** (`villa` + `generic`, new `DetailCollector.houseFront`):
  entrance steps, porch canopy on two slim pillars (veranda pillars — verified), balcony +
  lattice-coloured railing for ≥2 storeys on a hash subset (Street View verified), downpipe
  and AC unit on hash subsets. Front edge = road-facing side (same rule as tube houses).
  Hard cap so the streamed world stays bounded.
- **External staircase** (new `DetailCollector.externalStair`): sloped flight + landing to
  the first-floor balcony on a hash subset of bazaar-band tube houses (catalogue character),
  capped.
- **Balcony potted plants**: small green box on a hash subset of balcony slabs (catalogue),
  capped.
- **Lattice railing colours**: rail palette gains painted blue/green (catalogue).
- **Ridge caps** on pitched roofs (`roofs.ts pitched()`): two thin quads along the ridge.
- **Rooftop/parapet extension**: flat-roof `villa`/`generic` houses join the existing
  rooftop()+parapet treatment (previously generic-small only).

### 1d. Budget funding (geometry density trims, counts unchanged)

- Black tanks 8→6 radial segments; stainless tanks 8→6; satellite dishes 8×4→6×3 sphere.
  Instance counts identical; ~8–9k tris freed (unculled, demo) to fund 1c.

### 1e. Tests

New `tests/detailRound1.test.ts`: seed encode/decode round-trip (archetype + material +
source preserved); houseFront determinism + cap + archetype gating (tube never double-treated);
externalStair determinism + cap; villa fixture gains frontage detail; ridge-cap triangle
count + upward normals; tank/dish geometry triangle budgets; balcony pot cap.

## Rounds 2–5 checklist (later, one by one)

- [x] **Round 2 — Roads & lanes:** surface-tag-driven lane materials; open drains (parametric,
      flagged); culvert slabs; footpath slabs; junction aprons; real-mode damp/puddle
      darkening; width fidelity re-check vs MAH notes. (Done 2026-11-30; QC note at end.)
- [x] **Round 3 — Vegetation & ground:** neem/peepal crown variants; in-plot garden shrubs;
      soil/gravel plot surfaces; ground moisture variation; crown cost held ≤36 tris.
      (Done 2026-11-30; QC note at end.)
- [x] **Round 4 — People & vehicles:** clothing palette widening; cyclist/rider variety;
      scooter vs motorcycle parked variety; density matched to verified activity; faces
      remain beyond engine (recorded). (Done 2026-11-30; QC note at end.)
- [x] **Round 5 — Furniture, materials & lighting:** pole trim 106→~40 tris; wire sag +
      service drops; double-arm lamps; house meter boxes; shared weathering pass; cross-mode
      lighting/AO consistency. (Done 2026-11-30; QC note at end.)

Each round: audit delta → build → typecheck/tests/build → bench before/after → GLSL 0 errors
in color/mono/real/pixel → untouched-evidence → QC note appended here → parent pushes as its
own commit.

---

## DETAIL ROUND 1 — QC note (appended at build completion, 2026-11-30)

12-point inspection, same style as the MAH rounds. Status: **QUALITY INSPECTION complete;
FULLY COMPLETED not claimed** (engine/data limits below). No photorealism is claimed —
this is engine-ceiling detail from real data.

1. **Scope held.** Round 1 only (buildings & facades + roofs). Rounds 2–5 not started.
   No MAH zone module, `hospital.ts`, `park.ts`, or `explore.ts` (controls) modified —
   mtime evidence: all 16 protected files last modified 2026-11-29 15:09 → 2026-11-30
   10:17 UTC, before this session (~11:08 UTC); this round's edits are confined to
   `src/scene/buildings.ts`, `src/scene/details.ts`, `src/scene/roofs.ts`,
   `src/scene/realistic.ts`, new `tests/detailRound1.test.ts`, and this file.
   Hand pumps (`groundDetails.ts`) untouched, per user rule.
2. **Audit + plan.** Per-element current-vs-target audit above, grounded in the MAH
   verification notes and the Google Earth catalogue (lattice railings painted
   blue/green/white, external staircases, veranda pillars, potted plants, weathered
   black-grey flat roofs, black rooftop tanks).
3. **Archetype-aware seed.** `aSeed` now packs height-source (2 bits) + material
   (2 bits) + archetype (×16) + fraction. The fraction formula is unchanged, so all
   established hash patterns (lit windows, paint variance, detail placements) are
   preserved. `ARCHETYPE_CODE` + `seedParts()` exported from `buildings.ts`; both
   shaders decode identically. No tests pinned seed values before; new tests pin the
   round-trip.
4. **Stylised shader facade upgrade (zero triangles).** Per-building window cell
   width 2.7–4.0 m, varied window proportions, blank wall cells (10%; industrial 55%),
   window frames (white / dark wood / grey per building), iron grills on ~55% of
   buildings, framed panelled doors with lintel (wood/blue/green/maroon), brick joints
   for brick material, peeling paint (masked off windows), weathered black-grey
   flat-roof variant, sheet seams on pitched roofs, civic taller openings.
5. **Real-mode shader facade upgrade (zero triangles).** Same seed decode; archetype-
   aware ground floors — shopfronts for shophouse (and 40% of tube by hash), wide
   shutter door for industrial, house doors for villa/generic/residential tube;
   blank cells, grills, peeling paint (non-brick, non-glass), dark flat-roof variant.
   Houses no longer get shopfronts by default.
6. **Geometry upgrades (merged into existing instanced meshes, 0 new draw calls).**
   `DetailCollector.houseFront` (cap 600): porch canopy on two pillars + entrance
   steps for villa/generic houses (previously no street-level detail at all — 258 of
   1,825 snapshot buildings), balcony + lattice-coloured railing on a hash subset of
   2–4 storey houses, downpipe/AC on hash subsets. `externalStair` (cap 300, ~28% of
   eligible bazaar-band fronts): sloped flight + landing. Balcony pots (cap 250).
   Ridge caps on pitched roofs (`roofs.ts`). Flat-roof villa houses join the existing
   rooftop + parapet treatment. Demo effect: +883 `detail-boxes` instances.
7. **Budget funding.** Black tanks 8→6 radial segments (32→24 tris), stainless tanks
   8→6, satellite dishes 8×4→6×3 (56→30 tris). Instance counts identical.
8. **Tests.** `npm test`: **430/430 pass** (420 pre-existing + 10 new in
   `tests/detailRound1.test.ts` — seed round-trip, houseFront determinism/cap/gates,
   externalStair rate/cap, villa frontage through `buildBuildings`, ridge-cap
   triangles + underside invariant, tank/dish triangle budgets, pot cap).
   `npm run typecheck` clean; `npm run build` clean.
9. **Bench (demo, budget ≤40 calls / ≤300k tris).** Before (session start,
   pre-existing dist): 35 calls / 293,459–294,735 tris. After (fresh build): **35
   calls / 275,099 tris, two identical runs.** Unculled geometry accounting (same
   pipeline): 554,911 → 559,933 tris (+5,022 net: +13.5k additions, −8.5k trims).
   buildMs ~3.6k / mainThreadMaxMs 82–115 remain over their timing budgets —
   pre-existing SwiftShader/VM artefacts, unchanged in character. Real mode measured
   34 calls / 1,198,339 tris on the demo; Round 1's total geometry delta is +5k
   unculled, so this is not attributable to Round 1 — flagged for the Round 5
   materials/lighting pass.
10. **GLSL.** 0 shader errors in all 4 colour modes (color / mono / real / pixel),
    verified by loading the demo city in each mode and collecting shader/program
    console errors.
11. **Honest limits.** No photo-true per-building facades (impossible in this engine —
    recorded in the plan). Building heights remain heuristic where data has none.
    Parametric placements flagged: house balconies, external stairs, balcony pots,
    AC units, downpipes, rooftop clutter (incl. solar panels/heaters) are
    hash-gated parametric placements matching verified character as a class — they
    are NOT per-building surveyed facts. No readable invented text anywhere (signs
    remain blank/colour only). No storeys beyond data. Earlier areas' derivations
    and asserted counts unchanged (all 420 prior tests pass unmodified).
12. **Remaining (Rounds 2–5, one by one, each verified + pushed as its own commit):**
    Round 2 roads/lanes (surface-tag materials, parametric open drains flagged,
    culvert slabs, junction aprons); Round 3 vegetation/ground (neem/peepal crowns,
    in-plot shrubs, soil/gravel plots); Round 4 people/vehicles (clothing palette,
    cyclist variety, verified densities — faces beyond engine, recorded); Round 5
    furniture/materials/lighting (power-pole trim 106→~40 tris, wire sag + service
    drops, double-arm lamps, house meter boxes, real-mode triangle investigation).
    MAH-014 still waits until the user names it.

---

## DETAIL ROUND 2 — QC note (appended at build completion, 2026-11-30)

12-point inspection, same style as Round 1. Status: **QUALITY INSPECTION complete;
FULLY COMPLETED not claimed** (engine/data limits below). No photorealism is claimed —
this is engine-ceiling detail from real data. Round 2 ran after MAH-014 (579bfdd);
bench baseline below is the post-MAH-014 demo.

1. **Scope held.** Round 2 only (roads & lanes). Rounds 3–5 not started. Files
   changed this session (mtime evidence, session start epoch 1796040904):
   `src/scene/roads.ts`, `src/scene/buildCity.ts` (one append-last argument),
   `src/scene/realistic.ts` (append-last dirt branch in the asphalt fragment
   only — facade systems untouched), new `tests/detailRound2.test.ts`, and this
   file. Protected-file mtime diff vs pre-session snapshot: identical for all
   13 MAH modules + `hospital.ts` + `park.ts` + `explore.ts` (controls) +
   `buildings.ts`/`details.ts`/`roofs.ts` (Round 1 systems); `realistic.ts` is
   the single intentional change. Hand pumps (`groundDetails.ts`) untouched,
   per user rule. `streetDetails.ts` untouched (manholes unchanged — see 6).
2. **Audit delta.** Already present before this round: surface-tag colours
   (two buckets: paved class greys / one dirt tan), black-white kerb stones,
   open drain ribbons, edge lines + centre dashes, zebra crossings at
   junctions, wear shader (tonal drift, repairs, dust edges, wheel tracks,
   band cracks/potholes), speed breakers, manholes (primary only). Added by
   this round: seven surface kinds, dirt shoulders, grass verges, drain-cover
   slabs, culvert slabs, junction aprons, dirt-rut shader treatment, global
   wet-drain darkening, real-mode dirt branch, marking tint jitter.
3. **Surface kinds (data-driven).** `roadSurfaceKind()` maps the OSM `surface`
   tag to asphalt / concrete / paving / dirt / gravel / sand / grass, each
   with its own colour (`SURFACE_COLORS`); asphalt keeps the per-class greys.
   Compound tags take the first value. No tag → the pre-existing class
   inference (service + narrow residential = dirt), so **untagged roads render
   exactly as before** (pinned by test). Gobralya-18 honesty: its surface is
   UNVERIFIED in imagery; the data tag governs (OSM tags the north segment
   `unpaved` → dirt; untagged segments fall to plain inference) — never
   presented as definitively paved (pinned by test). New colours are pinned
   to the correct side of the wear shader's dirt-luminance branch and clear
   of the path/sidewalk/drain colour masks (numeric test).
4. **Dirt shoulders + grass verges.** Unpaved lanes sit in a wider pale dust
   apron (width + 2.2 m, per-kind shoulder colour, merged into the roads
   mesh, 0 new draw calls). Paved residential/tertiary lanes get grass
   verges outside the drain on a hash-gated ~55% of roads (Street View
   verified as a class — concrete curb/drain + grass verge, MAH-013 west
   point; which lanes carry them is **parametric, flagged**), capped at
   4,000 segments.
5. **Drains.** The wear shader now darkens the drain colour globally (wet
   channel) instead of only inside the MAH bands (bands add their stronger
   darkening on top). Concrete drain-cover slabs at ~15 m intervals on paved
   residential/tertiary/secondary lanes, hash-gated ~40%, capped at 1,500 —
   **parametric, flagged**. The drainage *network* remains UNVERIFIED
   (MAH-013/014 notes): no topology, flow or connectivity is invented;
   covers are surface dressing only. Manholes were left as-is (primary
   roads, `streetDetails.ts` untouched) to avoid shifting established
   placement streams.
6. **Culvert slabs (data-gated).** Where a ground-level, non-bridge road
   crosses a narrow data waterway (width < 8 m — the same threshold
   `landscape.ts` uses for river banks), a concrete slab + two headwall
   beams are emitted along the waterway line (capped at 300). Rivers/canals
   keep their bridge treatment; tunnels/elevated ways excluded. Honest
   limit: the OSM query fetches `waterway=river|canal|stream|drain` but not
   `waterway=ditch`, so culverts derive at stream/drain crossings only —
   the ditch west of Janaki Tol (OSM way 256949097) is not in the fetched
   data and gets no slab. Recorded, not forced.
7. **Junction aprons.** A flat disc of the higher-class road's asphalt at
   every data-derived junction — shared graph vertices (degree ≥ 3, the
   kerb cut-back nodes) plus geometric segment crossings (demo grid and
   some streamed ways cross without a shared vertex) — radius from the
   widest arm, deduped on a 2 m grid, capped at 500, merged into the roads
   mesh (0 new draw calls). Pure helpers `collectJunctions()` /
   `culvertCrossings()` / `segmentCrossing()` exported and unit-tested.
8. **Markings.** Per-road paint tint jitter only (worn lines, zero
   triangles). Edge lines + centre dashes already existed on main roads.
   **No zebra crossings were added** — the ones in the scene pre-date this
   round (junction arms in `roads.ts`); imagery shows no zebras in
   satellite (MAH notes), so they remain pre-existing parametric dressing,
   recorded here rather than extended. No readable text anywhere.
9. **Width fidelity re-check.** Rendered carriageway width equals the data
   width exactly (pinned by test: 6.6 m fixture → 3.3 m half-extent).
   The known discrepancy is data-side, not rendering: untagged residential
   lanes derive `lanes × 2.8 + 1 = 6.6 m` in `osm.ts` (width tag honoured
   when present), vs imagery EST 3–6 m (MAH-013: south lanes 5±1 m, west
   N–S 3–5 m; MAH-014: Gobralya-18 5–7 m, Harit Tole 3–5 m, Kiran Tol
   3–4 m). The derivation was **not** changed: it feeds traffic offsets,
   parked-car placement, lamp spots and zone bands city-wide, so retuning
   it inside a detail round would shift completed areas' derivations.
   Recorded honestly, not forced.
10. **Tests.** `npm test`: **463/463 pass** (445 pre-existing + 18 new in
    `tests/detailRound2.test.ts` — tag→kind mapping, inference preservation,
    Gobralya data-governs rule, legacy colour pinning, shader-mask colour
    distances, segment crossing, junction collection incl. 576-crossing
    grid + cap, culvert gating incl. river/bridge/tunnel exclusions,
    shoulder/verge/cover presence + determinism, apron triangles, width
    fidelity). `npm run typecheck` clean; `npm run build` clean.
11. **Bench (demo, budget ≤40 calls / ≤300k tris).** Before (post-MAH-014
    dist): 35 calls / 207,275 tris. After (fresh build): **35 calls /
    209,497 tris** (+2,222 rendered, 0 new draw calls; ±1–2k run variance
    from animated people/traffic as in Round 1). buildMs ~4.3k /
    mainThreadMaxMs ~143 remain over timing budgets — pre-existing
    SwiftShader/VM artefacts, unchanged in character.
12. **GLSL.** 0 shader compile/link errors in all 4 modes (color / mono /
    real / pixel), verified by loading the demo city in each mode and
    collecting console errors. The single recurring message in every mode
    is the pre-existing `PCFSoftShadowMap` deprecation warning
    (`CityScene.ts:326`, three r186) — not a shader error, unrelated to
    this round. The real-mode dirt branch is luminance-gated so asphalt
    vertices keep exactly their previous treatment.

**Honest limits.** No drainage network (unverified — covers are parametric
surface dressing); no zebra crossings added (pre-existing ones recorded, not
extended); Gobralya-18 surface stays data-governed, never asserted paved;
lane widths stay data-governed with the 6.6 m default discrepancy recorded
(not forced); ditch-tagged waterways are outside the fetched data, so
culverts derive at stream/drain crossings only; grass verges and drain
covers are hash-gated parametric placements matching verified character as
a class, not per-lane surveyed facts. Earlier areas' derivations and
asserted counts unchanged (all 445 prior tests pass unmodified).

**Remaining (Rounds 3–5, one by one, each verified + pushed as its own
commit):** Round 3 vegetation/ground (neem/peepal crowns, in-plot shrubs,
soil/gravel plots); Round 4 people/vehicles (clothing palette, cyclist
variety, verified densities — faces beyond engine, recorded); Round 5
furniture/materials/lighting (power-pole trim 106→~40 tris, wire sag +
service drops, double-arm lamps, house meter boxes, real-mode triangle
investigation). MAH-015 waits until the user names it.

---

## DETAIL ROUND 3 — QC note (appended at build completion, 2026-11-30)

12-point inspection, same style as Rounds 1–2. Status: **QUALITY INSPECTION
complete; FULLY COMPLETED not claimed** (engine/data limits below). No
photorealism is claimed — this is engine-ceiling detail from real data.
Round 3 ran after Round 2 (b5c7dee); bench baseline below is the
post-Round-2 demo.

1. **Scope held.** Round 3 only (vegetation & ground). Rounds 4–5 not
   started. Files changed this session (mtime evidence, session start
   epoch 1796042183): `src/scene/landscape.ts`, `src/scene/visualPatches.ts`
   (append-last shader lines only), `src/scene/groundDetails.ts`
   (append-last plot-greenery pass only — walls/gates/hand-pump code
   untouched), `src/scene/CityScene.ts` (four names appended to the
   `SMALL_DETAILS` distance-hide set), new `tests/detailRound3.test.ts`,
   and this file. Protected-file mtime diff vs pre-session snapshot:
   identical for all 14 MAH modules + `hospital.ts` + `park.ts` +
   `explore.ts` (controls) + `buildings.ts`/`details.ts`/`roofs.ts`/
   `realistic.ts` (Round 1 systems) + `roads.ts` (Round 2 system) +
   `parkDetails.ts`/`geometry.ts`/`buildCity.ts`. Hand pumps
   (`detail-hand-pumps`, 31 instances on the demo) untouched, per user
   rule. `park.ts` untouched — the "Central Park" discrepancy stands.
2. **Audit delta.** Already present before this round: one 36-tri crown +
   trunk instancing with per-tree hash variation (lean, yaw, scale, tint),
   mango/slim special trees, park/roadside tree scatter, bushes, grass
   patches, flat per-kind ground colours, field bund lines, river banks.
   Added by this round: three crown archetypes (scale profiles),
   forest-landuse canopy infill, stream tree-lines + damp bank ribbons,
   per-field season tint + per-field bund tint, lane-edge grass tufts,
   in-plot soil/gravel yards + shrubs + hedge rows + gate flower pots,
   ground-moisture shader mottle.
3. **Crown archetypes (character, not species).** `crownArchetype(x, z)`
   assigns spreading (neem/peepal-type character) / round / slender from
   a position hash — **no rng draws**, so every established per-tree draw
   (yaw, lean, height factor, tint) is preserved exactly. The archetype
   is a scale profile on the single shared 36-tri crown geometry
   (`CROWN_ARCHETYPE_SCALE`: spreading 1.35×/0.8×, round 0.95×/1.0×,
   slender 0.72×/1.35×), keeping ONE `crowns` InstancedMesh (real mode
   swaps crown geometry by name — multiple meshes would have cost +2
   draw calls). Round crowns get a darker tint clone (×0.85). Trunks take
   the height factor only. Crown cost held at exactly 36 tris (pinned
   by test). Honest limit: archetypes are scale profiles on one geometry,
   not distinct crown meshes; in real mode the swapped geometry means
   archetype variety is scale-only. No per-tree species is claimed.
4. **Forest infill (data-gated).** `forest` landuse polygons (e.g.
   Salghadi Jungle E of Shalghadi Rd) get a denser-canopy infill pass on
   their own rng stream (density area/55, cap 500/ring + 1,200 total,
   scale 1.0–1.5) appended after the established park scatter, with the
   same free/off-road clearance. Placements are **parametric within the
   data polygon, flagged** — the polygon is real, individual tree
   positions inside it are hash-scattered, matching verified dense-canopy
   character as a class.
5. **Stream tree-lines + damp banks (no water surfaces).** Narrow data
   waterways (width < 8 m — the same threshold Round 2 used for culverts)
   gain a tree-line on both banks (own rng stream, 6 m sampling, ~55%
   gate, cap 500, scale 0.9–1.4) and a damp bank ribbon in the greens
   mesh (`#8a7a5c`, width + 3 m, cap 2,000 segments). **Stream water
   surfaces are NOT modelled** (water UNVERIFIED per MAH-013/014 notes) —
   the pre-existing narrow-waterway water ribbons in `landscape.ts` were
   left untouched (not added by this round). Wide waterways get neither
   (pinned by test).
6. **Field season tint (parametric, recorded).** `fieldTint(id)` ramps
   deep green `#74984a` → base `#a2ba6c` → dry `#b3a06d` by area-id hash;
   other area kinds keep their exact base colours (pinned by test).
   Bunds take a per-field `bundTint(id)`. This is a **parametric season
   tint, not surveyed crop state** — no per-plot crop is claimed. Tint
   colours are pinned >0.095 (linear space) from the ground-tone shader's
   park-green/plaza-cream colour masks so fields never enter those
   branches (numeric test over 500 ids).
7. **Lane-edge tufts (parametric, flagged).** Grass tufts along
   residential/tertiary lane edges (own rng stream, 7 m sampling, offset
   just past the carriageway edge, ~35% gate, cap 1,200, ground-level
   only, sway material) as mesh `detail-lane-tufts`. Complements Round
   2's grass verges without duplicating them (verges are flat ribbons;
   tufts are small 3D clumps). Paths/service lanes get none (pinned).
8. **In-plot greenery (data-gated subset, parametric placement).** A new
   appended pass in `groundDetails.ts` targets exactly the wall-eligible
   building subset (same first hash draw as the walls pass, replicated —
   that pass is untouched), with its own per-building rng and caps
   (`MAX_PLOT_SOIL` 900, `MAX_PLOT_SHRUBS` 900, `MAX_PLOT_POTS` 400):
   soil/gravel yard slabs in the ring between house and wall
   (`detail-plot-soil`), shrubs just inside the wall ring + hedge rows
   along the longest edge on a hash subset (`detail-plot-shrubs`), and
   terracotta flower pots flanking the gate gap (`detail-plot-pots`).
   Clearance mirrors the walls/pumps: inside the wall ring, outside the
   house footprint, off carriageways, in bounds (pinned by test). Demo
   counts: soil 533/900, shrubs 900/900, pots 400/400. Placements match
   verified walled-plot character as a class (MAH-013 notes); which plot
   gets what is hash-chosen — **parametric, flagged**. No readable text.
9. **Ground moisture (shader only).** `patchGroundTone` gains an appended
   moisture mottle: low-frequency fbm darkens greenish ground toward a
   damp tone (≤45% mix). No new uniforms (serialize-safe, pinned by
   test); park/plaza branches unchanged.
10. **Tests.** `npm test`: **482/482 pass** (463 pre-existing + 19 new in
    `tests/detailRound3.test.ts` — crown 36-tri budget, archetype
    determinism/distribution/profile ordering, existing OSM-tree spots
    preserved exactly, crown determinism, forest-vs-park infill + caps,
    stream tree-line gating (narrow vs wide), damp-bank presence,
    fieldTint determinism/mask-distance/bund range/render application,
    tuft gating + determinism, plot greenery counts/caps/clearance/
    determinism, tall-building exclusion, hand pumps still build,
    moisture-shader append). `npm run typecheck` clean; `npm run build`
    clean.
11. **Bench (demo, budget ≤40 calls / ≤300k tris).** Before (post-Round-2
    dist): 35 calls / 209,077 tris. After (fresh build): **35 calls /
    208,927 tris** — the four new meshes are small-detail distance-hidden
    at the bench camera and crown archetypes are scale-only, so the
    rendered count is unchanged within run variance. Unculled geometry
    accounting (same pipeline): 1,783,183 → 1,814,379 tris (+31,196),
    meshes 101 → 105. Demo tree count unchanged at 7,329 (the demo has
    no forest polygons or narrow waterways — forest infill and stream
    tree-lines derive in the streamed world; pinned by fixture tests).
    buildMs ~4.2k / mainThreadMaxMs ~102 remain over timing budgets —
    pre-existing SwiftShader/VM artefacts, unchanged in character.
12. **GLSL.** 0 shader compile/link errors in all 4 modes (color / mono /
    real / pixel), verified by loading the demo city in each mode and
    collecting console errors. The single recurring message in every
    mode is the pre-existing `PCFSoftShadowMap` deprecation warning
    (three r186) — not a shader error, unrelated to this round.

**Honest limits.** Crown archetypes are scale profiles on one 36-tri
geometry (real mode: scale-only variety); no per-tree species claimed.
Forest infill, stream tree-lines, lane tufts and plot greenery are
hash-scattered parametric placements inside real data areas, flagged —
not surveyed per-tree/per-plot facts. Field tint is a parametric season
tint, not surveyed crop state. Stream water surfaces NOT modelled (water
UNVERIFIED); pre-existing narrow-waterway water ribbons untouched.
Moisture mottle is shader variation only. Earlier areas' derivations and
asserted counts unchanged (all 463 prior tests pass unmodified).

**Remaining (Rounds 4–5, one by one, each verified + pushed as its own
commit):** Round 4 people/vehicles (clothing palette, cyclist variety,
verified densities — faces beyond engine, recorded); Round 5
furniture/materials/lighting (power-pole trim 106→~40 tris, wire sag +
service drops, double-arm lamps, house meter boxes, real-mode triangle
investigation). MAH-015 waits until the user names it.

---

## DETAIL ROUND 4 — QC note (appended at build completion, 2026-11-30)

12-point inspection, same style as Rounds 1–3. Status: **QUALITY INSPECTION
complete; FULLY COMPLETED not claimed** (engine/data limits below). No
photorealism is claimed — people read as real humans as far as this engine
allows (user rule 2026-11-30), faces remain beyond it. Round 4 ran after
Round 3 (1653ecc); bench baseline below is the post-Round-3 demo.

1. **Scope held.** Round 4 only (people & vehicles). Round 5 not started.
   Files changed this session (mtime evidence, session start epoch
   1796043060): `src/scene/humanModel.ts` (append-last body API +
   skin/hair material recording), `src/scene/people.ts` (palette widening
   + seed-derived variety), `src/scene/traffic.ts` (tint=2 shader branch,
   walker/vehicle geometry, palette appends), `src/scene/streetDetails.ts`
   (scooter variant + parked-car scale post-passes, palette appends), new
   `tests/detailRound4.test.ts`, and this file. Protected-file mtime diff
   vs pre-session snapshot: identical for all 14 MAH modules +
   `hospital.ts` + `park.ts` + `explore.ts` (controls) +
   `buildings.ts`/`details.ts`/`roofs.ts`/`realistic.ts` (Round 1) +
   `roads.ts` (Round 2) + `landscape.ts`/`visualPatches.ts` (Round 3).
   `groundDetails.ts` untouched — hand pumps stay, per user rule.
   `trafficModel.ts` untouched (mixes/densities unchanged).
2. **Audit delta.** Already present before this round: 9 rigged GLTF
   characters with clothing tints (walkers + per-area idlers), low-poly
   instanced pedestrians (2 skin tones, shirt colour, fixed trousers),
   6 vehicle kinds with riders (moto helmet, bicycle/tempu skin-tone
   heads), parked cars/bikes, vendor carts. Added by this round: GLTF
   skin-tone/hair-colour/phase/build variety, wider clothing palettes
   everywhere, pedestrian arms + trouser variety + backpacks, rider legs
   (moto/bicycle), tempu rear passengers, blank red car plates, bus
   underbody + blank destination box, truck cargo in cab colour, parked
   scooter variant, parked-car build variety.
3. **GLTF cast variety (seed-derived, zero new draws).** `humanModel.ts`
   now records skin/hair material names at load (`classifyParts` also
   returns them; clothing classification unchanged) and each body gains
   `setSkinTone` (warm multiply over the model's own skin), `setHairColour`
   (black→grey, biased dark) and `setPhase` (one mixer advance so the cast
   does not walk in lock-step). `people.ts` derives all four (plus a
   ±5% height / ±6% width build jitter, feet on the ground) from the
   person's existing seed via pure helpers (`skinToneFor`,
   `hairColourFor`, `phaseFor`, `bodyScaleFor`) — **no new rnd() draws**,
   so every existing person's route, speed, start and tint draws are
   byte-identical. `TOP_TINTS` 12→24 and `TROUSER_TINTS` 5→10 (lookup
   only). Honest limits: Anne's texture-atlas materials cannot take
   skin/hair tints (no-op there); heights stay adult-proportioned (a
   scaled adult is not a child — no child depictions, per MAH-012);
   bags/hats on GLTF bodies would need bone attachment the facade does
   not expose — bags went to the instanced pedestrians instead;
   sitting poses skipped (only the two women models carry a Sitting
   clip and seat positions are not exposed to the people system).
   **Faces remain beyond the engine — recorded, not claimed** (heads
   keep the models' own clean treatment; no fake facial features added).
4. **Instanced pedestrians.** `walkerGeometry(skin, bag)` (exported):
   trousers now tint=2, shirt + new arms tint=1, skin-tone head, optional
   dark backpack — 50 tris plain / 60 with bag (was 30). The `applyTint`
   shader gains the tint=2 branch (dark desaturated derivative of the
   instance colour); tint 0/1 output is unchanged (clamp + same mix,
   pinned by test). Backpack carriers (~25%) come from a spawn-index
   hash, not the RNG stream. Walkers split skin × bag = 4 meshes
   (+2 draw calls); `walkers[skin*2 + bag]`. Speed/stride variety already
   existed (per-person speed + height/width scale) and is untouched.
5. **Riders & passengers.** Moto riders gain legs angled to the pegs;
   cyclists gain legs frozen mid-pedal (one forward, one back — static
   instanced geometry cannot articulate, recorded). Tempus gain two rear
   passengers (tint=2 clothing, skin-tone heads, seated under the
   canopy). Helmet colour variety was **not** split into extra meshes
   (draw-call budget; the white helmet stays — recorded). Riders remain
   seated on their vehicles exactly as before (geometry-only additions,
   no placement changes).
6. **Vehicles.** Cars gain blank red plates front/rear (Nepal plates are
   red; **no readable text or numbers invented**). Buses gain a dark
   underbody slab + blank pale destination box (no text). Truck cargo
   boxes take the cab colour at shade 0.82 (painted cargo bodies are the
   local norm) instead of one fixed pale. Headlights remain night-only
   quads (off in day, as before). Per-kind triangles: moto 60, car 60,
   bus 50, truck 40, bicycle 50, tempu 160 (pinned by test). Parked-car
   geometry deliberately unchanged (30 tris — it funded the Round 1
   crowns; plates at kerb distance are low-value, recorded).
7. **Parked two-wheelers & cars.** ~40% of parked bikes become scooters
   (step-through: floorboard, front shield, seat — 60 tris) as
   `detail-parked-scooters` (+1 draw call), split by **position hash in
   a post-pass** — the per-road RNG streams in `streetDetails.ts` are
   untouched, so every established placement (benches, bins, cars,
   carts…) is byte-identical (pinned by fixture: same counts, same first
   positions, bikes+scooters = baseline total). Parked cars gain build
   variety by the same post-pass (25% taller SUV-like, 15% lower
   hatch-like via instance scale; no new mesh). `PARKED_COLORS` 8→12,
   `BIKE_COLORS` 4→7 (lookup only).
8. **Density honesty.** No densities changed: traffic mixes, hour
   profiles, walker/vehicle caps and per-area boosts are untouched
   (`trafficModel.ts` not modified). Demo accounting confirms identical
   stats (vehicles 1,043 shown at hour 12, people 281, same per-kind
   mix). Fixture counts equal the pre-round baseline exactly (pinned by
   test). **No ambulances or emergency vehicles** — `VEHICLE_KINDS` is
   pinned to the six verified kinds; no double-deckers/trams/other
   unverified types. No exaggerated traffic or artificial crowds
   (user spec, MAH-013).
9. **Palettes.** Traffic `PALETTE`/`CLOTHES`/`BAZAAR_CLOTHES` widened by
   appends only (same r() draw counts; only colour mapping shifts — no
   test pinned colours, all 482 prior tests pass unmodified).
10. **Tests.** `npm test`: **500/500 pass** (482 pre-existing + 18 new in
    `tests/detailRound4.test.ts` — per-kind geometry budgets, blank-plate
    colour, tempu passenger tint/skin, walker arms/tint channels,
    applyTint shader branch, fixture counts = baseline, backpack share,
    construction determinism, spawn caps, no-emergency-kinds, scooter
    geometry + hash helpers + fixture split with positions preserved,
    GLTF helper ranges/distribution, classifyParts skin/hair bands).
    `npm run typecheck` clean; `npm run build` clean.
11. **Bench (demo, budget ≤40 calls / ≤300k tris).** Before (post-Round-3
    dist): 35 calls / 208,387 tris. After (fresh build): **37 calls /
    231,487 tris, two identical runs** (+2 calls: the two backpack walker
    meshes; +23,100 rendered tris from arms/legs/passengers/plates).
    Unculled geometry accounting (same pipeline as the session baseline):
    723,997 → 794,973 tris (+70,976), meshes 114 → 117 (traffic vehicles
    132,470 → 188,690; pedestrians 13,320 → 23,320; parked cars
    unchanged 22,350). buildMs ~3.8–4.2k / mainThreadMaxMs ~113 remain
    over timing budgets — pre-existing SwiftShader/VM artefacts,
    unchanged in character.
12. **GLSL.** 0 shader compile/link errors in all 4 modes (color / mono /
    real / pixel), verified by loading the demo city in each mode and
    collecting console errors. The single recurring message in every
    mode is the pre-existing `PCFSoftShadowMap` deprecation warning
    (three r186) — not a shader error, unrelated to this round.

**Honest limits.** Realistic faces remain beyond the engine (recorded —
no facial features claimed or faked). Anne (atlas model) takes no
skin/hair tints. Cyclist legs are a frozen mid-pedal pose (instanced
geometry cannot articulate). Helmet colours stay single (white) to hold
the draw-call budget. Sitting poses not added (only 2 of 9 models carry
a Sitting clip; seat positions are not exposed to the people system).
GLTF bags/hats not added (no bone-attachment facade). Child proportions
not depicted (adult cast scaled ±5% only; MAH-012 no-child-depictions
rule stands). Parked cars keep the 30-tri geometry (no plates). All
variation is hash/seed-derived parametric dressing on verified character
— no per-person identities, no readable invented text, no new vehicle
types, densities unchanged. Earlier areas' derivations and asserted
counts unchanged (all 482 prior tests pass unmodified).

**Remaining (Round 5, verified + pushed as its own commit):** Round 5
furniture/materials/lighting (power-pole trim 106→~40 tris, wire sag +
service drops, double-arm lamps, house meter boxes, real-mode triangle
investigation). MAH-015 waits until the user names it.

---

## DETAIL ROUND 5 — QC note (appended at build completion, 2026-11-30)

12-point inspection, same style as Rounds 1–4. Status: **QUALITY INSPECTION
complete; FULLY COMPLETED not claimed** (engine/data limits below). No
photorealism is claimed — this is engine-ceiling detail from real data.
Round 5 ran after Round 4 (486ecf1); bench baselines below are the
post-Round-4 demo. This round closes the detail series (R1–R5).

1. **Scope held.** Round 5 only (street furniture, materials & lighting).
   Files changed this session (mtime diff vs pre-session snapshot,
   session start epoch 1796044208): `src/scene/powerDetails.ts` (pole
   trim/variation, telecom boxes, wire sag variety, service drops),
   `src/scene/buildCity.ts` (one append-last argument — house anchors),
   `src/scene/landscape.ts` (lamp section only: double-arm variant +
   arm trim; crown/vegetation systems untouched — diff hunks confined
   to lines 76–92 helpers and 792–839 lamp section),
   `src/scene/streetDetails.ts` (dustbin geometry trim + bin colours
   only — Round 4 parked cars/scooters untouched),
   `src/scene/groundDetails.ts` (appended meter-box pass only — walls,
   gates, Round 3 plot greenery and hand-pump code untouched),
   `src/scene/CityScene.ts` (two `SMALL_DETAILS` names + lamp-bulb
   warm-up), `src/scene/propColliders.ts` (`lamps-double` post-base
   collider), `src/scene/realistic.ts` (real-mode crown tessellation
   only — facade systems untouched), new `tests/detailRound5.test.ts`,
   and this file. Protected-file mtime diff vs pre-session snapshot:
   identical for all 14 MAH modules + `hospital.ts` + `park.ts` +
   `explore.ts` (controls) + `buildings.ts`/`details.ts`/`roofs.ts`
   (Round 1) + `roads.ts` (Round 2) + `visualPatches.ts` (Round 3) +
   `humanModel.ts`/`people.ts`/`traffic.ts` (Round 4). Hand pumps
   (`detail-hand-pumps`, 31 instances on the demo) untouched, per user
   rule (also test-asserted).
2. **Audit delta.** Already present before this round: poles + wires +
   transformers (powerDetails), single-arm lamps + bulbs + solar panels
   (landscape), benches/dustbins/billboards/bus shelters/direction
   signs (streetDetails), gates/walls/hand pumps (groundDetails), shop
   utility boxes (details.ts), lamp light pools + night windows
   (nightLights/CityScene). Added by this round: pole geometry trim +
   per-pole variation, pole telecom boxes, per-span sag variety,
   pole→house service drops, double-arm lamps, house meter boxes,
   dustbin trim + weathering colours, pole/transformer weathering
   tints, lamp-bulb dusk warm-up, real-mode crown trim.
3. **Pole trim (the funding saver).** Bazaar pole 106 → **44 tris**
   (crossarm/telecom boxes → square tubes 8 tris each, foundation box
   → capped square tube, insulator bumps dropped — 9 cm boxes at
   8.6 m are sub-pixel from the street; wires still land on the
   crossarm ends). Standard pole 34 → 26 tris. Transformer 56 → 48
   tris (7 → 6 segments). Silhouettes pinned by test (9 m height,
   1.7 m crossarm span). Demo effect: `detail-power-poles-bazaar`
   45,474 → 18,876 tris, `detail-power-poles` 8,806 → 6,734,
   `detail-transformers` 6,104 → 5,232 (unculled).
4. **Per-pole variation (zero RNG draws).** `poleVariation(x, z)` —
   height 0.92–1.08×, crossarm length 0.88–1.12×, shaft thickness
   0.92–1.08×, lean ±0.6° — pure position hash, so every established
   per-road draw (side, transformer rolls) is preserved. Wire attach
   heights/offsets follow each pole's scale (`span` now takes per-end
   heights); transformer height follows. Crossarm *count* stays two
   on every pole (a single-arm variant would cost a draw call; length
   variation covers the read) — recorded. Per-span sag varies ±35%
   around base (`sagFor`, midpoint hash). Parametric, flagged: which
   pole leans how is hash-chosen, matching verified character as a
   class (concrete poles ~every 30–40 m on lanes, MAH-013 notes;
   dense poles + wire bundles, MAH-014 notes) — positions remain the
   established data-anchored spacing, never surveyed.
5. **Telecom boxes + service drops.** Telecom/junction cabinets
   (0.5×0.7 m + conduit stub, 24 tris) on a ~15% hash subset of poles
   at ~3.1 m facing the road, capped at 200 (`detail-telecom-boxes`,
   demo 102) — SV2 character (MAH-013 notes), parametric, flagged.
   Service drops: from pole (~6.4 m) to the nearest house wall within
   18 m on a ~55% hash subset, capped at 400, merged into the existing
   wires mesh (0 new draw calls; demo +1,776 wire tris ≈ 296 drops).
   House anchors are real building rings + heights passed append-last
   from buildCity (capped 6,000). Topology is pole-to-house only — no
   wire network beyond road-following spans is invented; without
   anchors, drops never derive (test-pinned).
6. **Double-arm lamps.** ~35% of lamp posts (index hash, own salt) get
   a second arm on the far side — verified character (Street View SV1
   double-arm solar lamps, MAH-013; Airport Rd lamps mostly
   double-arm, MAH-014). Lamp spots carry no road class, so which
   posts are double is parametric, flagged. Arms trimmed to square
   tubes (single 22 → 18 tris, double 26). Double posts ride
   `lamps-double` (+1 draw call); bulbs gain a second instance per
   double post (demo 732 → 986 bulbs) so night light pools follow
   automatically. Solar-panel index rule unchanged (test-pinned).
   Double-arm post colliders follow the 0.2 m post base via the
   trunk-bounds path (`propColliders.ts`), not the 2.7 m arm span.
   Demo: 478 single + 254 double posts.
7. **House meter boxes.** Appended pass in `groundDetails.ts` on
   exactly the wall-eligible subset (same first hash draw replicated;
   walls/Round 3 passes untouched): grey cabinet (0.42×0.58 m) +
   conduit stub on the house wall beside the gate edge at ~1.1 m, on
   a ~70% hash subset, capped at 700 houses (`detail-meter-boxes`,
   demo 224 houses / 448 instances). Clearance: centre outside the
   footprint (back face 2 cm clear of the wall — no overlap into
   buildings), off carriageways, in bounds (test-pinned). Shops keep
   their existing utility boxes (details.ts); no double-treatment.
   Parametric, flagged; no readable text.
8. **Dustbins + weathering.** Bin geometry 56 → 36 tris (7 → 6
   segments, open rim band over the closed body cap; demo
   19,768 → 12,708 tris). Placements byte-identical (geometry-only
   change; test-pinned determinism). Per-bin weathering colours by
   position-hash post-pass (faded greens/greys/rust-browns) — no RNG
   draws, placement streams untouched. Poles/transformers/telecom
   boxes gain per-instance weathering tints (0.82–1.06 grey
   multiplier, position hash). Boundary pillars already exist
   (landmarkDetails Phase 4 + gate pillar caps) — not duplicated.
   Pole-mounted signs not added: existing blank direction signs +
   billboards already carry that character; no readable invented
   text anywhere. No zebra crossings added, no street clocks
   (verified absent), no fences beyond compounds.
9. **Lighting polish.** Lamp bulbs now warm up with dusk
   (smoothstep ramp on bulb colour alongside the existing pool
   intensity ramp) instead of snapping to full brightness at
   night > 0.35. New geometry casts/receives shadows via the
   existing instancing helpers; meter-box wall offset (2 cm) and
   plinth cap avoid coplanar z-fighting. Cross-mode check: GLSL 0
   errors in color/mono/real/pixel (see 12); mono patching applies
   to the new Lambert materials automatically (instance colours
   multiply through).
10. **Real-mode triangle investigation (measured).** Before this
    round: real mode **36 calls / 1,164,737 rendered tris** vs colour
    mode 37 / 229,807 on the same demo. Attribution: the entire
    delta (+934,930) is the real-mode crown geometry swap —
    2,107 demo crowns × (480 − 36) tris = 935,508 (run variance
    accounts for the difference). **Pre-existing, not Round 1 or
    Round 5 related** (the swap predates the detail series; Round
    1's +5k unculled delta was never the cause). Fix applied within
    scope: satellite crown blobs detail 1 → 0 (main blob keeps
    detail 1), 480 → 180 tris/crown, same layout/lumps/colours/
    blended normals. After: real mode **37 calls / 536,429 tris**
    (−54%). The remaining excess over the 300k line is the
    deliberate real-mode fidelity choice (main-blob tessellation +
    PBR); hitting ≤300k in real mode would require gutting the
    crown design to ≤~69 tris/tree, recorded rather than forced.
    The 40/300k budget gates the default colour mode (bench), which
    this round holds (see 11).
11. **Tests + bench.** `npm test`: **516/516 pass** (500 pre-existing
    + 16 new in `tests/detailRound5.test.ts` — geometry budgets,
    silhouette pins, variation ranges/distribution, sag range,
    build determinism + applied variation, telecom share/cap,
    service-drop derivation/cap/reach + pole-placement invariance,
    lamp budgets/share/split/bulb doubling/solar-rule preservation,
    bin budget/determinism/colour variety, meter-box
    cap/clearance/determinism/tall-exclusion + hand pumps still
    build, real crown 180 tris). `npm run typecheck` clean;
    `npm run build` clean. **Bench (demo, budget ≤40 / ≤300k):**
    before 37 calls / 229,807 tris → after **38 calls / 233,599
    tris** (two runs 233,719/233,599; +1 call = double-arm posts;
    telecom/meter meshes are small-detail distance-hidden at the
    bench camera). Unculled accounting (same pipeline): 611,945 →
    **589,127 tris (−22,818)**, meshes 102 → 105 — the round funded
    itself from the pole/bin trims; rendered count rises slightly
    because service-drop wires and double-arm posts render at the
    bench camera while many trimmed poles sit outside the frustum.
    buildMs ~4.1k / mainThreadMaxMs ~76–115 remain over timing
    budgets — pre-existing SwiftShader/VM artefacts, unchanged in
    character.
12. **GLSL.** 0 shader compile/link errors in all 4 modes (color /
    mono / real / pixel), verified by loading the demo city in each
    mode (pixel via its toggle) and collecting console errors. The
    single recurring message in every mode is the pre-existing
    `PCFSoftShadowMap` deprecation warning (three r186) — not a
    shader error, unrelated to this round.

**Honest limits.** Pole positions remain data-anchored spacing (pole
positions outside Street View frames are UNVERIFIED per MAH-013/014
notes); per-pole variation, telecom-box and meter-box placement,
double-arm share, sag variety and service-drop targets are
hash-chosen parametric dressing on verified character as a class —
not surveyed per-pole/per-house facts. Insulator bumps dropped as
sub-pixel (recorded). Crossarm count stays two per pole. Service
drops attach at the nearest wall point with a generic height rule —
individual house wiring is not surveyed. Real mode remains over the
300k line by deliberate fidelity choice (see 10). Earlier areas'
derivations and asserted counts unchanged (all 500 prior tests pass
unmodified).

**DETAIL SERIES CLOSE-OUT (Rounds 1–5, all complete):** R1 buildings
& facades (8487946), R2 roads & lanes (b5c7dee), R3 vegetation &
ground (1653ecc), R4 people & vehicles (486ecf1), R5 furniture,
materials & lighting (this round). Every element of the scene has
been pushed to the engine's data-driven ceiling one by one, each
round verified (typecheck/tests/build/bench/GLSL/untouched-evidence)
and pushed as its own commit. Standing limits, recorded across the
series: no photo-true facades or faces (engine ceiling), heights
heuristic where data has none, parametric placements flagged per
round, stream water/drainage networks unverified and unmodelled,
real-mode triangles over the default-mode budget by fidelity
choice. MAH-015 waits until the user names it.

## DETAIL ROUND 6 — QC note (appended at build completion, 2026-12-02)

User directive (2026-12-02): "continue to make 15% more better more
detailed and push in github". Status: **QUALITY INSPECTION complete;
FULLY COMPLETED not claimed** (engine/data limits below). Full QC at
`~/workspace/goals/vidhyalayaa-3d-map-development/hidden_files/DETAIL-R6-QC.md`.

Shader-first uplift, **+0 triangles, +0 draw calls** (bench identical
before/after: 35 calls / 289,539 tris; unculled pins 424,147 /
669,811 unchanged). Files changed (mtime diff): `buildings.ts`,
`realistic.ts`, `roads.ts`, `visualPatches.ts`, `traffic.ts`,
`streetDetails.ts` + new `tests/detailRound6.test.ts` (639/639 tests;
9 new). GLSL 0 shader errors in color/mono/real/pixel.

- **Facades (both shaders):** plinth band + sunlit lip, window
  joinery (centre mullion + transom, thirds on a hash subset), side
  reveals, glass vertical gradient, algae/moss low on damp walls,
  efflorescence patches, deeper under-slab shadow (stylised),
  flat-roof expansion joints + 3-way roof tint variety, moss on
  pitched/tile roofs (hash subset), wider per-sheet tin tint range.
- **Roads (both shaders):** city-wide asphalt crack network (worn
  stretches, distance-faded), concrete panel joints (tight colour
  band — surface truth preserved), stone-sett paving pattern,
  stones through dirt lanes, crumbling edges; real mode adds tar
  seams around repair patches, oil drip spots, aggregate speckle.
- **Ground (both shaders):** worn desire-path streaks on green
  ground, leaf litter clustered in damp patches, mid-scale clump
  octave; real soil gains stones + dust drift.
- **Vehicles/people (shader only):** per-instance condition fade
  (sun-faded paint / worn cloth, `gl_InstanceID` hash — stable per
  slot, no flicker) and glass tint variety in `applyTint`; tint
  0/1/2 semantics unchanged (R4 test passes unmodified).
- **Props:** benches, bus stops, manholes gain per-instance
  weathering colours (position-hash post-pass, no RNG draws,
  placements byte-identical) joining R5's bins/poles/transformers.

Honest limits: variation is parametric character (hash/noise), never
per-building surveyed fact; concrete-joint mask is deliberately tight
(catches only near-untinted concrete lanes — tinted ones keep the
plain read rather than risk joints on asphalt); no manhole/shader
placement invented (manholes already exist as geometry); contact
darkening beyond the existing building-base AO needs wall-position
data the ground shader cannot see — not faked; shadow softness is
already PCFSoft (radius is a no-op there) — left alone; clothing
pattern breakup beyond per-instance fade needs fragment work in the
limb materials — deferred, recorded. Update-path JS untouched
(applyTint change is shader-string only); bench buildMs within noise
(4,098 vs 4,188 baseline, SwiftShader artefact band).

## VEHICLE ROUND 1 — QC note (appended at build completion, 2026-12-02)

User directive (2026-12-02, master prompt): ultra-realistic vehicles —
detailed bodies, real glass + interiors, proper wheels, front-wheel
steering, natural driving/stopped/parked mix, Nepalese kinds, blank
plates. Status: **QUALITY INSPECTION complete; FULLY COMPLETED not
claimed** (engine limits below). Full QC at
`~/workspace/goals/vidhyalayaa-3d-map-development/hidden_files/VEHICLE-R1-QC.md`.

Shader-first with targeted geometry, tri budget freed by optimizing
wheels (side wheels keep only the outer cap: 24 tris vs 32; plates are
2-tri quads vs 10-tri boxes). Bench 35 calls / 294,425 tris (baseline
291,199; +1.0k–3.2k rendered across runs, VM variance; budget
≤40/300k). Tests 654/654 (15 new in `tests/vehicleRound1.test.ts`;
re-pins in detailRound4/animationRound1/vegetationRound1, documented,
no assertion weakened). GLSL 0 shader errors in color/mono/real/pixel.
Update cost 0.64–0.74 ms/frame fixture (R3 ~1.0) — no regression.
Files changed (mtime diff): `traffic.ts`, `realistic.ts`,
`streetDetails.ts`, `poiDetails.ts` + 4 test files. Snapshot, MAH
zones, people, densities, hand pumps untouched.

- **Body geometry:** bumpers (car/bus/truck/tempu), mirrors
  (car/bus/truck), moto headlight lens, bus destination board seated
  on glass, truck rear underrun bar. Per-kind dimensions audited in
  real ranges (car 4.40×1.98×1.57, bus 11.10×2.72×3.05, truck
  7.63×2.55×3.15, moto 1.88, bicycle 1.78, tempu 2.49×1.42×1.95);
  all kinds minY = 0.
- **Detail shader (`applyVehicleDetail`, after applyTint, all modes
  incl. parked):** glass sky-gradient + frame edges + tint variety +
  interior silhouettes (dashboard/seat backs/headrests; bus pillars
  every 1.15 m), paint lower-dust + scratches, door seams/handles/
  sills, truck cargo joints every 1.3 m, headlight/grille/taillight
  lenses, 5-spoke rims + hub + sidewall + tread grooves (rotate with
  the wheel).
- **Steering:** front wheels yaw in the limb shader by `aAnim.y`;
  `steerFor` = clamp(atan(WHEELBASE·yawRate/max(speed,0.6)), ±0.55),
  damped, held when stopped. Car wheels moved ±0.8→±0.78 (cap was
  coplanar with the body face, z-fighting — caught in close-up
  inspection, fixed, re-shot clean).
- **Behaviour:** buses/trucks slow on narrow data roads
  (`narrowFactor` 0.55/0.75/0.9) and take turns slower
  (`turnSpeedFactor` = curvature²). Player-yield instant stop
  contract untouched. Ride height 0.05→0.04.
- **Parked:** two-wheelers grounded (wheel-line boxes; previously
  floated 0.145–0.18 m) + stand lean ±0.09–0.16 rad (hash post-pass,
  positions/RNG untouched); 8 poiDetails parked materials + street
  parked cars gain the detail shader.

Honest limits: shared instanced models per kind — no per-photograph
vehicle reconstruction; side wheels keep only the outer cap (inner cap
dropped for budget, invisible from outside); parked two-wheelers get
wheel-line boxes, not full wheels; glass interiors are silhouettes
behind opaque glass; no wheel-arch cutouts (pre-existing body shape);
variation parametric (hash/noise), never surveyed fact; plates stay
blank red quads (no invented registration numbers). Close-up
inspection: headless render harness per kind (front ¾ / rear ¾ / side
/ wheel) — all six kinds inspected, harness deleted after.

## VEHICLE ROUND 2 — QC note (appended at build completion, 2026-12-02)

User directive (2026-12-02, second master prompt): vehicles that look
real at close range — curved panels, wheel arches, wipers, antennas,
exhausts, badges, panel gaps; metallic paint / clearcoat / real rubber /
environment-reflecting glass; visible interiors (seats, steering wheel,
dashboard, driver); close-range inspection front/rear/side/aerial.
Status: **QUALITY INSPECTION complete; FULLY COMPLETED not claimed.**
**No photorealistic claim** (the user's own prompt requires this):
shared instanced models per kind, no per-photograph reconstruction.
Full QC at
`~/workspace/goals/vidhyalayaa-3d-map-development/hidden_files/VEHICLE-R2-QC.md`.

Shader-first; three small geometry additions funded by trimming tempu
canopy posts to crossed-quad fins (40 → 16 tris). Bench 35 calls /
289,873 tris (round-start baseline 35 / 291,345 on this VM; budget
≤40/300k — net negative). Tests 679/679 (10 new in
`tests/vehicleRound2.test.ts`; re-pins in detailRound4/vegetationRound1/
qualityRound2/vehicleRound1, documented, no assertion weakened). GLSL 0
shader errors in color/mono/real/pixel. No per-frame CPU changes
(shader strings + static geometry only). Files changed (mtime diff):
`traffic.ts` + 5 test files. Snapshot, MAH zones, people, densities,
hand pumps, QR2 render settings untouched.

- **Materials (`applyVehicleDetail`):** fresnel from an instance-aware
  view normal (`vVehViewNormal`) — clearcoat-style sheen + fwidth-faded
  metallic flake on paint (hash subset of vehicles), curved-panel
  highlight rolloff, underbody contact darkening; glass = fresnel
  environment reflection (sky top / ground bounce) over a lighter
  interior base so silhouettes read; rubber grey variation + per-vehicle
  wear, second sidewall ring, rim fresnel sheen.
- **Body detail (shader, 0 tris):** wheel-arch recesses (dark well +
  pressed lip highlight, fwidth band-limited, arch radius = wheelR×1.25
  — test-pinned > tyre radius), mud spray behind rear wheels, hood/trunk
  panel-gap lines (car), blank grille badge (shape only, no logo/text),
  side indicators, fuel cap ring (car), exhaust outlet + soot streak
  (car/bus/truck/tempu), wipers + rearview mirror on windscreens.
- **Interiors:** steering-wheel ring + driver head/shoulders (Nepal
  right-hand drive; moving traffic only — parked vehicles stay empty,
  test-pinned), rear headrests, bus passenger heads at hash-occupied
  seats. Silhouettes behind opaque glass, close-range gated (`micro`).
- **Wheels:** brake disc in spoke gaps, lug nuts on the hub circle,
  contact-patch darkening (position-based, stays at the bottom while
  spinning), sidewall scuff.
- **Moto:** exhaust pipe + muffler and engine cooling fins drawn on the
  engine slab (shader). Bicycle geometry unchanged (rider-dominated).
- **Geometry:** car shark-fin antenna (4 tris), truck exhaust stack +
  antenna fin (14), bus roof AC pod (10) — funded by tempu canopy posts
  becoming fins (−24/tempu). Shown-traffic net −3,862 tris; unculled
  demo +348 (parked/detail sets only).

Honest limits: shared instanced models per kind — no per-photograph
vehicle reconstruction, no photogrammetry; arch recesses are painted
shading, not cut-out geometry (the real wheel sits behind the body
face inside the painted arch — verified at close range, no clipping);
interiors are silhouettes behind opaque glass, not modelled cabins;
parked cars (separate 30-tri geometry with a TYRE slab) get only
partial arch paint above the slab; variation parametric (hash/noise),
never surveyed fact; plates and badges stay blank (no readable text).
Close-range inspection: headless render harness per kind (front ¾ /
rear ¾ / side / wheel / interior) — all six kinds inspected, glass
contrast tuned once from the shots, harness deleted after.

## VEHICLE COMPLETION ROUND — QC note (appended at build completion, 2026-12-02)

QUALITY INSPECTION complete; FULLY COMPLETED not claimed (data/engine
limits below). Directed 2026-12-02 ("dont miss anything... fix them
all") against the vehicle missing-list. All seven items addressed:

- **Body variants (car kind):** four hash-selected bodies — sedan/hatch
  (208 tris), pickup with open bed walls + tailgate (248), boxy tall
  SUV with roof rails (234), cab-forward microvan (214) — real Nepalese
  class dimensions (Bolero/Scorpio classes), each with its own shader
  detail parameters (glass band, arches, seams). Mix ≈ 40/20/25/15
  (parametric, spawn-index hash). +3 draw calls (one mesh per variant).
- **Turn indicators:** front/side/rear amber lenses blink while turning
  (steering signal), approaching a signed bend, pulling over (kerb
  side) or rejoining (traffic side); parked/stopped-straight dark.
  Blink phase per vehicle (no unison flashing). Moto headlight-plate
  strips included.
- **Motorbike mirrors:** crossed-quad stalk+mirror fins (+8 tris/moto,
  134 total), outboard of the bars.
- **Tempu reshape:** Bajaj RE form — two-step front cowl, raked
  windshield, roof on fin posts, open sides, rear bench, driver +
  handlebar (204 tris, was 206).
- **Real interior geometry:** dashboard, two front seat backs with
  headrests, RHD steering fin, rearview mirror in every car variant;
  rear bench in pickup/SUV/microvan; bus seat-row benches + driver
  seat; truck cab interior. Glass is screen-door see-through at close
  range in moving traffic only (parked glass stays opaque, R2
  silhouettes kept as the far read).
- **Night headlight beams:** additive light-pool quads ahead of moving
  vehicles (merged into the existing lights mesh, gradient in shader,
  intensity = night × fade; bicycles none), brighter lenses at night
  via `uVehNight`. Fully off by day; no per-vehicle lights.
- **Kerb-parking manoeuvres:** a hash subset (~25%) of cars on wide
  two-way roads periodically indicates, pulls to the kerb, stops
  18–43 s, indicates and rejoins. Car-following, the no-overlap clamp
  and the instant player-yield stop are untouched (a parked car is a
  stopped leader at the kerb lateral; mirror check guards both
  lateral moves). No opening doors (out of scope).

Budget: fixed-hour (12:00) settled bench 35/285,599 → **38 calls /
291,229 tris** (budget 40/300k). Spent ≈ +6,756 (mirrors +3,592, car
family +2,167, bus +224, truck +360, beams 0 by day); freed ≈ −1,126
(bicycle 6-segment wheels −576, tempu reshape −286, bus/truck mirrors
became fins −264); net +5,630 measured. Peak-hour (17:48) reads
44/431k — over budget before this round too (traffic-density driven;
this round's peak delta ≈ +12k, proportional). Tests 692/692
(679 + 13 new in tests/vehicleCompletion.test.ts; 5 documented
re-pins). GLSL 0 errors in colour/mono/real/pixel, day + night.
Traffic.update 1.06 ms/frame fixture (R3 ≈ 1.0 — no regression).

Honest limits: shared instanced models — variants are class-typical
bodies, not per-photograph reconstructions; variant lengths (≤4.68 m)
exceed the 4.3 m traffic spacing envelope (min visual queue gap
≈0.8 m, documented); see-through glass is a screen-door dither at
extreme close range; parked street cars keep the single 30-tri
geometry (scale variety only, no parked variants) and the static
parked set does not exchange with traffic (kerb cycle is within
Traffic — the safe subset); bicycle/tempu-rear wheels are 6-segment
(hexagonal at close zoom, grounded); bus interior harness framing
missed (verified via front view + geometry tests instead); a
pre-existing R3 two-wheeler filtering artefact (moto easing back
alongside a tempu) was observed on the test fixture before parking
is possible — not introduced by this round, parking-involved pairs
hold the 1.2 m gap (measured min 1.204 m).

## Completion Round 3 (2026-12-02) — "built them all"

Every remaining fixable gap from the post-Vehicle/Map-Completion
still-lacking list. QC: COMPLETION-R3-QC.md (hidden_files).

- **Parked-car variants**: street-parked cars split into the four real
  classes (sedan 30 / pickup 70 / SUV 40 / microvan 40 tris) by
  position hash with per-variant detail shaders; fake scale variety
  removed. Placements byte-identical.
- **Rounder wheels**: caps scaled 1/cos(π/seg) + fragment circle-clip
  (discard beyond r×1.002) — round silhouette, 0 extra tris, band
  radius and ground contact unchanged.
- **Wider offline coverage**: 8 neighbour snapshot tiles (3×3, ~5.8
  km² vs 0.64) from one wide live fetch with centroid-ownership
  splitting; runtime merge dedupes by id (centre authoritative, 721
  trees byte-identical, centre file untouched by generation). 11,413
  offline buildings.
- **Finer near glass**: interleaved-gradient dither + fully clear pane
  within ~8 m head-on; far behaviour unchanged.
- **Graze fix**: lateral keep-out clamp + 4-pass spawn separation —
  zero plan-view overlaps over 1,800 frames incl. spawn (was 43 cm).
- **Opening doors**: kerb-side door panel per car variant (tag 7,
  shader hinge), opens 1.5–6 s into the kerb stop; parked street cars
  stay closed. Exchange + reverse-in NOT done (forward-only model;
  static set stays separate — stated plainly).
- **Peak tiering**: adaptive cull radius (220 m noon → ~160 m peak);
  peak bench 44/405,925 → 44/330,627 (−18.6%, still ~10% over the
  noon budget at peak by design choice — pop-in trade-off).
- **Heights**: 0 of 464 heuristic resolved (no live source carries
  them; pinned honestly).
- **Park A**: MAH-006 verified pin now snapshot data; anchor derives,
  rectangle still gated out (~12.8 m < 15 m gate on current road
  data) — partial, nothing invented.
- **CI tiles**: Kanchanpur budget 30 → 60 min, job timeout 180 min;
  measured 53 s/tile single-stream from the agent VM.

Budget: noon bench 38/291,229 → **38/291,339** (+110 door panels;
parked variants culled at bench framing, +5,820 unculled). Tests
**716/716** (705 + 11 new). GLSL 0 errors 4 modes. Honest limits:
faces, photo-facades, post-2023 heights, surveyed outlines remain
engine/data limits; peak hour ~10% over budget by choice; Park A
rectangle + reverse-in/exchange not built (reasons in QC).

## Realism Round 3 (2026-12-02) — "20 percent more realistic everything"

Shader/material/lighting-first, +0 tris / +0 calls. QC:
REALISM-R3-QC.md (hidden_files).

- **Ground contact AO** (new `src/scene/groundAO.ts`): real building
  footprints rasterized to a 1024² distance field (chamfer transform,
  3.5 m falloff), sampled by stylised ground/road patches and realistic
  ground surfaces (strengths 0.42/0.30). Applied in `build()` and per
  streamed chunk; uniforms re-created on deserialize (test-pinned).
- **Night stars** on the stylised sky dome (night × (1−sun), above
  horizon). Real-mode Sky unchanged.
- **Dry crowns**: ~13% hash subset of trees, straw-brown clump patches,
  both modes.
- **Water sun sparkle**: noise-threshold glints, fresnel-weighted,
  distance/fwidth faded.
- **People**: trouser woven check (tint=2) in the clothing shader;
  `patchClothWeave()` UV weave on mapped cast clothing (top/trousers).
- **Vehicles**: windscreen sun strip on a hash subset (audit found
  R1/R2/QR2 already saturated the rest).
- **Buildings**: ~8% hash-subset open windows (dark interior, no sheen,
  never lit at night, never on glass-wall facades), both shaders.
- **Props**: weathering colours extended to speed-breakers, milestones,
  direction signs, lamp posts (bulbs untouched), dusty solar-panel subset.

Budget: bench (plain harness) 43/304,129 → **43/304,009** (+0 calls,
−120 tris = traffic variance; zero geometry added). Noon-settled
recorded baseline 38/291,339 unchanged by design. Tests **732/732**
(716 + 16 new; two "no uniforms" pins re-pinned to assert exactly the
3 AO uniforms — documented, not weakened). GLSL 0 errors in
color/mono/real/pixel. All hash variation is parametric character of
existing things — nothing invented; hand pumps, helicopter, densities,
MAH zones, snapshot (721 trees byte-identical) untouched. Honest
limits: real-mode sky starless; AO texel ~0.8 m at demo scale (coarser
on district tiles); faces/photo-facades remain engine limits.

## Realism Round 4 (2026-12-02) — "looks same as exists" (data-driven fidelity)

User directive: "need everything more real that looks same as exist".
Theme: wire in real attributes the pipeline already carries but the
renderers ignored or collapsed — audited against live Overpass counts,
live Overture tiles and the bundled snapshot before building. Full audit
with coverage numbers: `hidden_files/REALISM-R4-QC.md` in the goal
workspace. Status: QUALITY INSPECTION complete, FULLY COMPLETED not
claimed. Built in the agent clone only — uncommitted; parent handles
laptop sync/commit/push.

- **Overture `road_surface`** (was read by nobody): ranged paved/unpaved
  values now reach `Road.surface` per piece in `roadsFromSegment`;
  renderer kinds already map paved→asphalt, unpaved→dirt. Centre-tile
  coverage 202/324 segments (126 unpaved, 76 paved). Surface truth now
  reaches the default Overture path, not only Overpass loads.
- **Lane dividers**: roads with 4+ lanes (OSM `lanes` tag where mapped,
  else class default — heuristic flagged) get dashed dividers at ±¼
  width in the existing markings mesh. +968 unculled demo tris.
- **Finer landcover classes** (`AreaFeature.sub` from OSM + Overture):
  orchard/vineyard (plantations — no paddy bunds, shader row stripes in
  both ground shaders), meadow (grass, fixing the old agriculture→field
  misroute with bunds), cemetery, scrub, wetland, quarry. Per-sub ground
  colours pinned clear of the park/plaza/forest shader masks.
- **Satellite land cover** (Overture `land_cover`, ESA WorldCover): was
  never read. Now palette-only ground tints (cover-forest/barren/crop/
  shrub/grass/urban) under mapped polygons; excluded from bunds and all
  tree-scatter rings. Centre tile: 69 polygons.
- **Intermittent waterways** (OSM tag + Overture `is_intermittent`):
  dry gravel bed instead of a flowing water surface; road culvert/bridge
  logic unchanged. Live: 5/137 waterways.
- **Sun initial state**: legacy Vietnam coordinates replaced with the
  active region's real location (28.964, 80.178); `setTime` already used
  the projection centre.

Audited and deliberately not wired (live counts in QC): building style
tags (0–1 of 18,771 — plumbing already correct, town has none), building
levels→window rows (GOB measured heights preferred; centre coverage 2),
`lit` (0), `roof:material`/`roof:direction` (0, kept-unread), crossings
(1 node), tree species (0), speed_limits (behaviour, out of scope),
Overture `infrastructure` layer (61 centre-tile features — walls/fences/
power towers; future geometry-round candidate), POI shop props
(ground-truth rule).

Budget: bench (plain harness) 43/303,759 → **43/304,935** (+0 calls;
+1,176 tris = 968 dividers + traffic variance). Noon-settled baseline
38/291,339 rises by at most the 968 divider tris (≈292.3k < 300k).
Tests **755/755** (732 + 23 new; two unculled-total pins re-pinned +968,
documented). GLSL 0 errors in color/mono/real/pixel. Snapshot/public
untouched (721 trees byte-identical); frozen data gains nothing —
benefits land on streamed/live loads. Honest limits: facades stay
palette-parametric over measured heights (no colour data exists for this
town); lane defaults heuristic; plantation row direction parametric;
land-cover edges coarse; faces/photo-facades remain engine limits.

## Realism Round 5 (2026-12-03) — "10% better" (night sky + mapped infrastructure)

User directive: "Make the map 10% better (realism round)". Map realism
only — no game features (cancelled by the user the same day). Theme:
close the two gaps R3/R4 left recorded — the starless real-mode night
sky, and the unread Overture `infrastructure` layer — plus moonlight
coherence. Full audit: `hidden_files/REALISM-R5-QC.md` in the goal
workspace. Status: QUALITY INSPECTION complete, FULLY COMPLETED not
claimed. Built in the agent clone only — uncommitted; parent handles
laptop sync/commit/push.

- **Real-mode stars**: the scattering Sky now carries the same hash
  star field as the stylised dome (R3 left real mode starless), riding
  on the faded background colour; the mesh stays visible at night
  while stars/moon are non-zero. Cloud-dimmed like the dome. +0 tris.
- **Moon**: computed moon position + illuminated fraction in `sun.ts`
  (same astronomy family as the sun). Moon disc + halo in both skies;
  the night key light now comes from the real moon direction when the
  moon is up and scales with phase (fixed fallback angle kept for
  moonless nights). Moonless-night shape unchanged.
- **Mapped infrastructure** (Overture `infrastructure` + OSM
  barrier/power — 61 centre-tile features live-counted): compound
  walls and fences as extruded ribbons, transmission towers as
  crossed-quad lattice pylons with sagging conductors between
  same-line towers. One merged vertex-coloured mesh, null when the
  dataset carries none. Bridges/ATM/bus stops/weirs deliberately not
  wired (owned by other pipelines or not honestly renderable).
- Demo fixture carries a small transmission line + compound walls so
  the bench exercises the renderer honestly (+258 unculled tris).

Budget: bench (plain harness, this VM) 38/293,953 → **39/294,461**
(+1 call for the infrastructure mesh, present only when data carries
it; +258 unculled demo tris). Within 40/300k; headroom now ~5.5k tris
/ 1 call. Tests **775/775** (755 + 20 new; two unculled-total pins
re-pinned +258, documented). GLSL 0 errors in color/mono/real/pixel.
Snapshot untouched (721 trees byte-identical) — infrastructure lands
on streamed/live loads and the demo. Honest limits: "10%" is not
measurable — quantified as 3 systems improved at +258 tris/+1 call;
moon disc slightly oversized vs the true 0.5° for legibility; tower
lattice parametric; walls may overlap hand-placed MAH-zone walls
where data duplicates them (no mitigation); faces/photo-facades
remain engine limits.

## Realism Round 6 (2026-12-03) — "20% better" (budget freeing + grounding)

User directive: "i need 20% more better". Map realism only — no game
features (cancelled by the user 2026-12-03). Two-part round: free
bench headroom first, then spend part of it on the highest-value
remaining gaps. Full audit: `hidden_files/REALISM-R6-QC.md` in the
goal workspace. Status: QUALITY INSPECTION complete, FULLY COMPLETED
not claimed. Built in the agent clone only — uncommitted; parent
handles laptop sync/commit/push.

- **Part A — freed 16,396 bench tris + 4 calls** (39/300,441 →
  35/284,045, same-session baseline): ground slab rebuilt as a
  2-group geometry (was 6 material groups = 6 calls for 12 tris);
  trunks 4→3 sides; lamp posts/arms slimmer (18/26 → 14/20 tris);
  moto wheels 8→6 segments + rider legs as crossed-quad fins;
  tempu front wheel 8→6; sealed underbody top faces dropped; sky
  dome 24×12 → 16×10 segments. Crowns deliberately untouched
  (Quality R2 silhouette protection).
- **Contact shadows** (Part B): flat ellipse-clipped quad merged
  under every moving vehicle (detail shader clips + centre-darkens;
  sized inside body bounding boxes so dimension tests still measure
  bodywork) and a 4-tri disc under every pedestrian — moving things
  cast no shadow-map shadow and previously floated. Parked vehicles
  keep real shadows.
- **Hair** (Part B): 8-tri caps (top/back/sides, forehead = hairline)
  on walkers (head-yaw tagged), bicycle riders, tempu driver,
  coloured per skin tone. Tempu passenger caps trimmed for budget.
- **Water glitter + wet banks** (Part B, shader-only): view-dependent
  sun/moon specular streak from the perturbed normal in both waters
  (shared uniforms; sun by day, phase-scaled moon by night,
  cloud-dimmed), and shallow-margin darkening toward the banks.
  Audited-already-done and not rebuilt: sill streaks, wheel
  tracks/ruts, parapets, lamp pools, sun-colour ramp, sky sun disc.

Budget: bench (plain harness, this VM) 39/300,441 → Part A
35/284,045 → final **35/295,001–295,155** (two settled runs). Within
40/300k with more headroom than the round started (~5k tris / 5
calls). Tests **788/788** (775 + 13 new; tri-count pins re-pinned
with documented reasons). GLSL 0 errors in color/mono/real/pixel
(capture caught + verified an `outgoingLight` injection-point fix).
Snapshot untouched (721 trees byte-identical); densities, six
vehicle kinds, MAH zones, helicopter, hand pumps untouched; no
behaviour/update-path JS changed. Honest limits: "20%" is not
measurable — quantified as 4 systems improved at net −5.4k bench
tris / −4 calls vs baseline; contact shadows are opaque ellipses
(no sun-angle stretch); hair is a two-colour parametric cap;
glitter strength not visually tuned on this VM (shader-compile +
unit-pin evidence); faces/photo-facades remain engine limits.

## People Realism Round (2026-12-03) — "improve person character looks more real human improve 30 %"

User directive: "improve person character looks more real human
improve 30 %". People realism only — no game features (cancelled by
the user 2026-12-03). Full audit: `hidden_files/PEOPLE-REALISM-QC.md`
in the goal workspace. Status: QUALITY INSPECTION complete, FULLY
COMPLETED not claimed. Built in the agent clone only — uncommitted;
parent handles laptop sync/commit/push. Faces remain an engine
limit (not claimed, not faked); "30%" is not measurable — quantified
as 11 systems improved at net +796 bench tris / +0 calls.

- **Instanced pedestrians** (shader-first): per-instance 5-step
  skin-tone ramp over the 2 base tones (~10 effective tones);
  wrap lighting (0.35) on walker materials in both stylised and
  real modes; per-instance hair colour black→brown + ~8% grey;
  hash-selected ponytail fin (~27%, tag 12, rides head yaw); arms
  split at the elbow (sleeve fin tags 1/2 + bare forearm fin tags
  10/11, shader elbow flex with resting bend); independent trouser
  hue families (navy/brown/olive/charcoal); shoe/sandal hem band +
  shirt hem/collar lines; head crown gradient + gait-scaled head
  nod; idle weight-shift sway for standing walkers + stride yaw
  wobble (visual only — paths/behaviour untouched).
- **Riders**: bicycle rider gains arms to the handlebar (was
  armless; pedalling legs became fins to fund them); tempu driver
  gains arms to the bar; tempu passenger hair restored as fins
  (R6-trimmed caps at half cost).
- **Rigged cast**: skin material clones get wrap lighting +
  roughness floor 0.6 (`patchSkinSoft`, player body included);
  idlers slowly look around (wandering gaze via head-bone yaw).
- **Budget trims** (visual-loss-free): sealed head/trouser top
  faces dropped; sleeves + backpack as crossed fins; contact disc
  4-tri fan → 2-tri diamond (same silhouette). Walker 72→66 tris
  (82→70 bagged), bicycle 108→104, tempu 206→222.

Budget: bench (plain harness, this VM) 35/297,373 → **35/298,169**
(net +796 tris, +0 calls; budget 40/300k). Tests **799/799** (788 +
11 new in `tests/peopleRealism.test.ts`; tri-count/tag pins re-pinned
with documented reasons; densities and spawn RNG streams unchanged).
GLSL 0 errors in color/mono/real/pixel (Playwright capture with
camera movement; VM-proxy + PCFSoft warnings pre-existing). Snapshot
untouched (721 trees byte-identical); MAH zones, helicopter, hand
pumps, six vehicle kinds, all behaviour (avoidance, crossings,
car-following, player-yield stop) untouched. Honest limits: faces
remain an engine limit; hairstyles/clothing are parametric everyday
ranges (no uniforms/logos/text/identifiable persons); ponytail
hashes on instance id (can flip when the cull set reorders, same as
the Quality R2 cloth pattern); forearms/sleeves are crossed fins,
not volumetric limbs.

## Realism Round 7 (2026-12-06) — "more better" + relaxing sound

User directives: "next step and make it more better" → "Make the
3d-map more better (new round)", then "more realistic everything and
sound too that feels relaxing". Map realism + ambient sound only —
no game features (cancelled by the user 2026-12-03). Two-part round:
free bench headroom first, then spend none of it (shader + audio
only). Full audit: `hidden_files/REALISM-R7-QC.md` in the goal
workspace. Status: QUALITY INSPECTION complete, FULLY COMPLETED not
claimed. Built in the agent clone only — uncommitted; parent handles
laptop sync/commit/push.

- **Part A — freed 34,295 bench tris, 0 calls** (40/285,839 →
  40/251,544, same-session baseline): crown interior-face cull
  (36→23 tris/tree; faces buried inside another lobe dropped with a
  conservative ×0.80 ellipsoid test, silhouette bbox-identical);
  car/bus/truck wheel caps 8→6 segments (tread band stays 8,
  fragment circle-clip keeps caps round, −8 tris/vehicle, contact
  at y=0 preserved); lamp poles 4→3 sides (14/20→12/18 tris).
- **Water-damp ground field** (Part B, closes R6 future work):
  water-distance field mirroring the R3 footprint AO (real waterway
  ribbons at data width + water polygons, 6 m falloff) darkens
  ground toward the water as a wet-soil margin. Stylised ground +
  realistic soil/greens only; roads/bridges stay dry; intermittent
  channels excluded.
- **City-wide potholes** (Part B, shader-only): weaker pothole wear
  spots on paved roads city-wide (was bazaar/lanes bands only) +
  matching matte patches in real asphalt, distance/fwidth faded.
  Parametric wear, flagged.
- **Relaxing ambient sound** (Part B, new `ambientAudio.ts`):
  procedural WebAudio filtered-noise layers (wind, river water
  rising near water, distant town hum by day, nature rustle), all
  low and smoothly ramped. Off by default; toolbar sound button +
  Settings volume slider; pref `tinymap:sound`; context only from
  user gesture. User-requested experience feature (helicopter
  precedent) — synthesized, not recordings of Mahendranagar.

Budget: bench (plain harness, this VM) 40/285,839 → **40/251,544**
(−34,295 tris, 0 calls; budget 40/300k, ~48k tris headroom). Tests
**822/822** (799 + 23 new; tri-count/uniform pins re-pinned with
documented reasons). GLSL 0 errors in color/mono/real/pixel
(Playwright capture across modes + night). Snapshot untouched (721
trees byte-identical); densities, six vehicle kinds, MAH zones,
helicopter, hand pumps untouched; no behaviour logic changed.
Honest limits: "more better" is not measurable — quantified as 6
systems at net −34,295 bench tris; damp margin is soft darkening,
not surveyed moisture; potholes parametric; sound synthesized and
not heard on this VM (unit-pinned gains/filters only); faces/
photo-facades remain engine limits.

## Realism Round 8 (2026-12-06) — "20% more realistic"

User directive: "make the game 20% more realistic" ("game" = the
3d-map experience, 2026-11-30 precedent; map realism only — no game
features, cancelled by the user 2026-12-03). Shader/pure-logic round:
+0 triangles, +0 draw calls. Full audit: `hidden_files/REALISM-R8-QC.md`
in the goal workspace. Status: QUALITY INSPECTION complete, FULLY
COMPLETED not claimed. Built in the agent clone only — uncommitted;
parent handles laptop sync/commit/push.

- **Sky anti-banding dither** (stylised dome + real Sky): ±1/255
  interleaved-gradient dither kills dawn/dusk gradient banding.
- **Wet sheen** (real mode): the R7 water-damp field now also eases
  soil/greens roughness toward 0.55 where wet (wet soil reflects
  more); roads/bridges still dry; stylised mode unchanged.
- **Night contact shadows**: vehicle contact blobs soften 0.4 → 0.68
  with `uVehNight` (diffuse moon/lamp light); daytime unchanged.
- **Ambient-sound easing**: water/town gains follow smoothstep
  (endpoints + midpoint identical to R7 linear ramps — no level
  changes, smoother swell/settle; listen-check still owed).

Budget: bench (plain harness, this VM, same session) 35/240,814 →
**35/241,082** (+268 = traffic variance; round adds 0 geometry;
budget 40/300k). Tests **829/829** (822 + 7 new; one R6 shader pin
re-pinned with documented reason). GLSL 0 errors in
color/mono/real/pixel (Playwright capture across mode switches +
camera drags). Snapshot untouched (721 trees byte-identical);
densities, six vehicle kinds, MAH zones, helicopter, hand pumps
untouched; no behaviour logic changed; MAH-015 not started; main
not merged (integration remains a separate pending step).
Honest limits: "20%" is not measurable — quantified as 4 systems at
0 tris / 0 calls; dither is ±1/255 (invisible by design, banding
removal not capturable headlessly); wet sheen strength follows the
MAH damp-patch family, not measured soil reflectance; sound easing
changes curve shape only — levels still need a user listen-check;
faces/photo-facades remain engine limits.

## Realism Round 9 (2026-12-06) — "30% more quality in everything"

User directive: "make more realistic feel with increasing 30% quality
in everything and push then" (map realism only — no game features,
cancelled by the user 2026-12-03). Shader/pure-logic round: +0
triangles, +0 draw calls. Full audit: `hidden_files/REALISM-R9-QC.md`
in the goal workspace. Status: QUALITY INSPECTION complete, FULLY
COMPLETED not claimed. Built in the agent clone only — uncommitted;
parent handles laptop sync/commit/push.

- **Tree canopy shade**: the R3 ground-AO field now also rasterises
  real data-tree canopies (2.2 m discs at data.trees positions), so
  ground/roads darken under real trees, not only beside buildings.
  Procedural fill trees excluded (ground truth only).
- **Foliage sun backlight** (both modes): looking toward the
  sun/moon through a crown, leaves transmit light and glow warm —
  view-dependent term reusing the shared glitter uniforms; the
  up-facing warm/cool gradient had no view dependence before.
- **Ambient-sound altitude**: wind rises 0.06 → 0.10 and nature
  rustle settles 0.05 → 0.03 with camera height (full at ~120 m);
  street-level values identical to R7/R8 — no level changes blind.
- **Field-texture anisotropy**: contact-AO and water-damp field
  textures get anisotropy 8, staying sharp at grazing street-level
  angles instead of smearing along the view direction.

Budget: bench (plain harness, this VM, same session) 35/252,202 →
**35/253,336** (+1,134 = traffic variance; round adds 0 geometry;
budget 40/300k). Tests **837/837** (829 + 8 new). GLSL 0 errors in
color/mono/real/pixel (Playwright capture across mode switches +
camera drags). Snapshot untouched (721 trees byte-identical);
densities, six vehicle kinds, MAH zones, helicopter, hand pumps
untouched; no behaviour logic changed; MAH-015 not started; main
not merged (integration remains a separate pending step).
Honest limits: "30%" is not measurable — quantified as 4 systems at
0 tris / 0 calls; canopy radius is the mid-range instanced scale,
not per-tree measured; backlight strength is a fixed warm lift, not
measured leaf transmittance; sound altitude curve is pure logic —
levels still need a user listen-check; faces/photo-facades remain
engine limits.

## REALISM ROUND 10 — 40% More Realistic (2026-12-06)

"40%" is not measurable; quantified as 4 systems improved at +0 tris /
+0 calls (shader + pure-logic only). Built on top of R9 (uncommitted
in the agent clone at build time; R9 pushes first, R10 as its own
commit). Audit first: facades, roads, water, vehicles, people, props,
lamp pools (nightLights.ts), brake lights, sun disc, sill stains and
puddles were already done in R3–R9/Detail-R6/Quality-R2 — only these
four genuine gaps were built.

1. **Sun-stretched ground shade** (`groundAO.ts`, `CityScene.ts`):
   the R3/R9 contact field is now sampled toward the sun (shared
   `GROUND_AO_SUN` uniform, pure `sunShadeOffset`), so wall/canopy
   shade stretches to the anti-sun side at low sun (up to ~3 m) and
   is unchanged at noon/night. Cache keys bumped
   (`groundToneWDS`, real `AOS`).
2. **Star twinkle, both skies** (`CityScene.ts` dome,
   `realistic.ts` real Sky): per-star ±20% sine at ~0.4 Hz, phase
   from the existing star hash, driven by the shared clock. Still
   generic sparkle — no constellations claimed.
3. **Camera-speed wind** (`ambientAudio.ts`, `CityScene.ts`): wind
   layer rises with camera travel speed (full at 25 m/s, fly/race
   pace). Speed 0 keeps R7–R9 gains exact; altitude+speed cap at
   the 0.15 peak. Listen-check still owed (R7 caveat stands).
4. **Dew sparkle on real greens** (`realistic.ts`): sparse hash
   glints on grass catch the sun/moon glitter light at grazing view
   angles, AA-faded, gated by `uGlitterAmt`. Cache key `DW`.

Verification: typecheck clean; 845/845 tests (837 + 8 new in
`tests/realismRound10.test.ts`; two uniform-list pins re-pinned with
documented reason for `uGroundAOSun`); build clean; bench
same-session 35/257,900 → 35/258,766 (+866 traffic variance, zero
geometry; budget 40/300k); GLSL 0 errors in color/mono/real/pixel.
Snapshot untouched (721 trees byte-identical). Honest limits: shade
stretch is a uniform field offset, not per-building cast shadows;
twinkle amplitude is a fixed ±20%; dew glints are hash sparkle, not
measured moisture; sound remains synthesized, levels unheard on a
real speaker; faces/photo-facades remain engine limits. QC:
hidden_files/REALISM-R10-QC.md.

## PEAK DETAILING ROUND — GTA-Level Push + Park Birds (2026-12-06)

User directives: "make it gta level peak detailing pushing its best
limit to make everything realistic the birds flying in park everything
looks real every vibe look real" + "much detailing like gta character
and everything looks more real". GTA-level photorealism is not
reachable in this engine (stylised Three.js, open data, fixed bench
budget) — quantified instead as **4 systems at +308 bench tris / +1
draw call** (the birds), everything else shader/logic at 0 tris. Map
realism only — no game features ("GTA character" = people look more
real, not a game layer). Audit first: facades, roads, water,
vehicles, props, vegetation, lighting were saturated by R3–R10 /
Detail-R6 / Quality-R2 / Vehicle rounds — the genuine remaining gaps
were birds (absent) and three walker-life items.

1. **Park birds** (new `src/scene/birds.ts`, wired in `CityScene.ts`):
   14 procedural birds (22 tris each, one InstancedMesh = 1 draw
   call) circling the real park derived from data (MAH-006 Park B
   centre/radius first, then Park A, then the largest park-kind
   area; absent when the dataset has no park). Wings flap in the
   vertex shader (~1.6 Hz, per-bird phase, slow flap/glide
   modulation); pure deterministic flight model (golden-angle
   spread, 16–25 m, gentle bank/bob). Birds roost at night (hidden
   past night factor 0.55). **User-approved experience feature,
   same class as the helicopter — NOT a realism claim**: no species,
   flock size or flight path is surveyed; neutral unmarked plumage.
2. **Walker foot roll** (`traffic.ts` limb shader, `ankle` flag):
   verts below y 0.10 rotate around the ankle through the step
   (toe-off / heel-strike), gait-scaled. Shader-only.
3. **Backpack sway** (tag 13 + `bagSway` flag): the bag fin
   counter-sways around its shoulder pivot, lagging the step.
   Geometry unchanged (66/70 tri pins hold).
4. **Stride matched to height**: walk phase advances by
   distance / hScale at both call sites, so tall walkers take
   longer steps instead of skating (phase is visual-only;
   positions/speeds/behaviour untouched).

Verification: typecheck clean; 855/855 tests (845 + 10 new in
`tests/peakDetailing.test.ts`; no re-pins needed); build clean;
bench 35/262,600 → 36/263,176 (+1 call / +308 tris birds, rest
traffic variance; budget 40/300k); GLSL 0 errors in
color/mono/real/pixel. Snapshot untouched (721 trees
byte-identical). Honest limits: birds are parametric ambience, not
surveyed wildlife; ankle pitch is a hem rotation, not a modelled
foot; faces/photo-facades remain engine limits; sound untouched
(listen-check still owed). QC: hidden_files/PEAK-DETAILING-QC.md.

## Realism Completion Round — fix everything fixable (2026-12-06)

User directive after the full realism audit: "perform all in real
way". All eight audit items attempted; per-item status in
hidden_files/REALISM-COMPLETION-QC.md.

1. **Tighter cast shadows** (`CityScene.ts`): `shadowExtentFor`
   tightens the directional shadow camera to 280 m in near modes
   (walk/fly/helicopter/jet/race/tuktuk/bike) and recentres it on
   the focus via the generalized `recenterWorldLighting`; map mode
   keeps the full extent. Same 4096 map over a smaller area =
   sharper true cast shadows where the player stands.
2. **Reverse-in kerb parking + spot turnover** (`traffic.ts`):
   new parkState 4 — pull-over overshoots the spot by ~4 m, stops,
   reverses in at ≤0.8 m/s (held while a follower is within
   MIN_FOLLOW_GAP + 1.5 m), then parks with the door cycle as
   before. Vacated spots are recorded per path (`kerbSpots`, cap
   4, dedupe 3 m) and the next pull-over prefers one 6–32 m
   ahead. Densities and zero-overlap guarantees preserved (test-
   pinned at dt 1/60). Static parked set exchange stays blocked
   (separate dressing meshes, fixed instance counts).
3. **Peak-hour performance**: `cullRadiusFor` steepened to
   220·clamp((750/shown)^0.6, 0.5, 1) (17:48 peak 160→150 m, noon
   unchanged at 220; re-pin documented in completionRound3 tests)
   + small details hide while >1,100 vehicles are shown.
4. **People life** (`humanModel.ts`, `people.ts`): seated pose
   (`setSeated` — additive thigh/shin rotations + 0.45 m hip drop,
   bones found by name across rig families); 3 seated on park
   avenue benches, 2 on station waiting benches, 2 conversation
   pairs (pavilion + ticket counter) — appended last, rnd stream
   for existing cast unchanged. Faces remain engine limit.
5. **Interior depth** (`buildings.ts`, `realistic.ts`): interior
   mapping behind glass — parallax back wall, hash furniture
   blocks, floor band, brighter ceiling; distance-faded past
   160 m; curtains/open panes keep their read. Plain blocks only,
   no invented text/signs.
6. **Water reflections** (`visualPatches.ts`, `realistic.ts`):
   reflected-sky gradient by mirror-ray elevation + broad
   sun/moon sheen path in both waters, night-dimmed via the
   glitter amount. Shader-only.
7. **LOD pop-in smoothing**: `detailTierFor` hysteresis (near
   show <820 / hide >880, small show <570 / hide >630) replaces
   hard toggles; vehicles fade by scale over the last 18 m of the
   cull radius, walkers over the last 12 m (collision size keeps
   full fade).
8. **Junction signals: BLOCKED** — no traffic-signal data exists
   anywhere in the OSM/Overture/OFM pipeline for this town
   (verified by grep + test pin). Nothing built; Animation R3
   yield behaviour unchanged. Ground truth: no invented signals.

Verification: typecheck clean; 868/868 tests (855 + 13 new in
tests/realismCompletion.test.ts; 2 documented re-pins); build
clean; noon bench 40/251,742 (baseline 40/251,812); peak probe
main-pass 52/133,924 (was 52/136,239), noon 52/140,385 (was
52/145,203); GLSL 0 errors in color/mono/real/pixel. Snapshot
untouched (721 trees byte-identical). Honest limits: shadow
tightening helps near modes only (map mode unchanged by design);
per-building height-scaled shadow length in the contact field
not feasible (field stores distance only); static parked-set
exchange blocked; seated pose is additive bone rotation, not a
sit clip (none exists in the rigs); interiors are shader rooms,
not modelled geometry; water reflection is a gradient + sheen,
not planar reflection; signals need data that does not exist.
QC: hidden_files/REALISM-COMPLETION-QC.md.

## Realism Round 11 (2026-12-08) — living windows, worn paint, brake-hold + reverse lamps, shopfront groups

Candidates verified against the code first: lit windows, tree
sway and brake-light brightening already existed (lit-window
subset `uLit`/`litShare`, canopy sway with gust envelope,
brake brightening at `accel < -0.8`), so only their genuine
gaps were built — no rebuild of done work.

1. **Shopfront standing groups** (`people.ts`): 6 new idlers in
   3 pairs flanking the existing single idler at three verified
   shopfronts (airportRoad bazaar spot, residential
   `cornerShops[0]`, hospitalRoad `pharmacyFrontages[0]`).
   Pure helper `shopfrontGroupFlanks(spot)` — 0.95 m either side
   along the footpath, both facing the spot (trio read);
   zero-length facing falls back to +x. Appended last so the
   existing cast's `rnd()` stream is unchanged.
2. **Living lit windows** (`buildings.ts`, `realistic.ts`):
   `rLit = r + 0.05 * sin(uTime * 0.021 + r * 47.0)` wobbles the
   lit threshold in both shaders — windows near the lit share
   switch slowly through the evening, average share stays
   `uLit`; `r` itself unchanged (shop shutter split static).
   Warm spill `spillLit` below lit windows, fading over ~0.8 m
   under the sill, doors/blank/shuttered/glass-wall excluded,
   upper floors only in real mode; emissive
   `vec3(1.0, 0.62, 0.30) * spillLit * uNight * 0.9`. Stylised
   wires `uTime` from `visualUniforms`; real already had it via
   `realUniforms`. Real cache key bumped to
   `'real-buildingsI11'` (source changed; Completion precedent);
   stylised rides `onBeforeCompile` source.
3. **Worn road paint** (`roads.ts`, `serialize.ts`):
   `patchMarkingWear(mat)` fades markings per ~2.5 m world cell
   (hash, wear 0.62–1.0, scalar on the off-white paint, AA-faded
   at distance), applied to the `markings` and `elevMarks`
   materials; idempotent guard; `userData.markingWear = 1`
   re-applied after the worker boundary in `serialize.ts`.
4. **Brake-hold + reverse lamps** (`traffic.ts`): `Vehicle`
   gains `brakeHold`; pure `brakeHoldFor` (1.2 s on hard
   braking, held while stopped in traffic, decays rolling,
   never for parked cars) and `taillightFor` (white reverse in
   reverse gear parkState 4 — the manoeuvre moves by distance
   with speed held at 0, so the state, not negative speed, is
   the signal — bright brake on hard braking or hold below
   0.5 m/s, dim otherwise). Turn indicators untouched;
   `debugVehicles()` gains `accel` + `brakeHold`.

Verification: typecheck clean; 881/881 tests (868 + 13 new in
tests/realismRound11.test.ts); build clean; noon bench 36/243,476
(budget 40/300k; cross-session delta vs Completion's 40/251,742
is the documented animated-traffic timing variance — the sim
advances during the build while rendering is paused, so vehicle
positions at the measured frame depend on build wall-time; this
round adds zero geometry to the demo scene, verified by headless
scene traversal: 0 people meshes in the demo); GLSL 0 errors in
color/mono/real/pixel. Snapshot untouched (721 trees
byte-identical). Honest limits: window switching is a hash
wobble, not surveyed occupancy; spill is an emissive wash, not
real light transport; paint wear is parametric, not measured;
reverse lamp covers traffic reverse-in only; shopfront groups
are background characters at data-derived spots. No
photorealism/GTA claims. QC:
hidden_files/REALISM-R11-QC.md.

## MAH-015 — Madan Chowk (single-n) + NH01 Canal Bridge (2026-12-08)

One place, fully detailed, per the user's one-by-one
directive: the NH01 × Mahakali Canal bridge junction at
the MAH-009 corridor's NW terminus (bridge centre
28.975246, 80.171375) — NOT Madann Chowk (double-n,
MAH-007, ~1.23 km SE; name classifiers keep them
separate, test-asserted). Verification cross-checked
Google Maps (satellite + Street View Sep 2024) and
Google Earth (1/17/2025) studies from MAH-007 §7 /
MAH-009 against fresh OSM (2026-12-08: bridge-flagged
trunk way 1090311736 ~41 m, canal way 256754156,
north-bank unpaved unclassified arm, SE residential arm,
south-bank path, Shiva Temple/Shiv Mandir nodes) and a
web name check (local name at NH01 UNVERIFIED — web
attaches "Madan Chowk" chiefly to the bazaar junction;
zone anchors on the verified bridge form, never a name).

1. **Zone** (`madanChowk.ts`): candidates = bridge-flagged
   Mahendra segments + Mahendra × waterway crossings;
   ≤60 m canal gate, ≥1 side arm ≤150 m, scored
   (bridge +4, arms ≤4, single-n POI +3), ties
   westernmost; 130 m disc. Snapshot NULL (south of
   NH01); demo derives via highway × river crossing.
2. **Geometry** (`poiDetails.ts`, one merged
   `detail-madan-chowk` mesh): white post-and-rail
   parapets both bridge edges, 4 abutment wing walls,
   16 B/W approach kerb blocks, plain green direction
   sign (text illegible — no lettering), multi-head
   floodlight, NW dirt apron + 3 timber piles,
   canal-bank stones along the data canal line.
3. **Density/life**: bench/bin/bike tier with
   skipEarlier015 (yields to MAH-009 corridor + all
   earlier), dense power band OR, mature-tree boost
   after MAH-014, traffic +0.24 / pedestrians ×1.8 OR'd,
   people route tier fifteenth + 3 idlers appended after
   the R11 shopfront groups (rnd stream preserved).
   Fictional background characters only; no island
   (verified none), no vendors (UNVERIFIED), no hand
   pumps added/removed (none observed).

Verification: typecheck clean; 893/893 tests (881 + 12
new in tests/madanChowk.test.ts; demo unculled-tris pin
re-baselined 382,921 → 385,337, +2,416 documented in
the pin comments — the new demo bridge mesh); build
clean; noon bench 36/244,222 (budget 40/300k; buildMs /
mainThread timing overages are the pre-existing
SwiftShader artefact). Snapshot untouched (721 trees
byte-identical). Honest limits: name UNVERIFIED,
snapshot non-coverage, parametric sign/floodlight/
apron/pile positions, canal bank form/depth
UNVERIFIED, heuristic heights, streamed activation
needs Mahendra-named NH01 ways (MAH-009 risk). No
photorealism/GTA claims. QC:
hidden_files/MAH-015-QC-REPORT.md; reference:
hidden_files/MAH-015-GEOGRAPHIC-REFERENCE.md.

Signboards + planting extension (2026-12-08, user
direction, same MAH-015 round/commit): refined plain
green direction sign (base plates, brackets, border
frame, back ribs, faded patch + rain streaks — no
lettering); 2 plain NH01 route markers (verified
corridor sign type, MAH-009 notes; speed-20/yellow
board/striped poles are Hospital Link/Campus Rd,
outside the disc; fresh OSM extract zero
traffic_sign/information/shop/tree/hedge tags — no
further boards or data trees to anchor; shop boards
stay with details.ts shopfronts + streetDetails
hoardings); canal-bank shrubs/grass along the data
canal line, apron-edge + approach-verge shrubs,
temple-corner shrubs on data worship POIs, parametric
mature corner trees (≤6, carriageway/canal/apron
guards; species UNVERIFIED, data trees untouched,
hand pumps still none). All merged into
detail-madan-chowk (no new draw call; demo
routeMarkers=2, bankPlanting=37, vergePlanting=4,
cornerTrees=4). Verification: typecheck/build clean
(dist rebuilt); 896/896 tests (+3 madanChowk:
route-marker gating, planting guards, corner-tree
clearances, no-text-fields); unculled pin re-baselined
+2,344 documented (387,681 colour / 655,523 real);
bench 36/249,228 (budget 40/300k); GLSL 0 errors
color/mono/real/pixel; snapshot 721 trees
byte-identical. Limits: marker/planting positions
parametric; merged corner trees static (no sway).

MAH-016 Mahakali Riverfront + Bridges (AREA-008,
2026-12-08; user direction: Google Earth/Maps deeply
for river/bridges/riverside roads, one area at a time,
signboards + plants/trees every round). Honest access
record: no live Maps/Earth session available to this
build — fresh OSM API extracts (Dodhara 9,206 el.,
barrage 8,399, Gaddachauki 16,392), Nominatim,
published sources, prior MAH-007/009/015 studies.
Verified: braided Mahakali/Sharda with sand/shingle
bars, scrub/wood/wetland banks, mapped dykes/groynes;
Dodhara Chandani suspension bridge (OSM 256828640,
1452.96 m × 1.6 m footway, 8 pylons 32.72 m, longest
span 225.40 m; flood-severed 2026-09-30 per Nov 2026
reports — dressed as mapped, damage recorded, no
broken geometry invented); Banbasa Barrage NH109D
trunk bridge (OSM 60869503) + Gaddachauki border/
immigration anchors; four-lane bridge/NH05 access
partial UNVERIFIED; catalogue "Gaddigoth Pul"
UNVERIFIED — never modelled/named (test-asserted).
Zone data-derived only (no hardcoded coords):
river-class width ≥20 m gate (12 m canal never
anchors; MAH-015 separate), bridge/crossing
candidates ≤80 m of river, scoring named-verified >
flagged > length > class, suspension signature =
long narrow footway bridge; disc r=420 m on best
crossing. Snapshot NULL (E of river); demo derives
motorable. Built (one merged mesh
detail-mahakali-riverfront): pylons/cables/anchors
or pier rows, parapet rails, groynes, dyke/bank
stones, sand-bar stones on data sand, plain
direction sign + route markers (no lettering),
bank/verge planting + corner trees (parametric,
species UNVERIFIED), skipEarlier016 density, dense
power OR, mature-tree boost, traffic OR + 3 idlers;
yields to MAH-009/015/Completeness R1. Verification:
typecheck/build clean (dist rebuilt); 908/908 tests
(+12 mahakaliRiverfront); unculled pin +15,044
documented (402,725 colour / 670,567 real); bench
41/251,134 this env (same-env zone-null baseline
40/251,812 — delta +1 merged mesh, tris in variance;
timing overages pre-existing SwiftShader artefact);
GLSL 0 shader/page errors color/mono/real/pixel;
snapshot 721 trees byte-identical. Limits: no live
imagery, Gaddigoth/four-lane UNVERIFIED, snapshot
non-coverage, parametric positions. QC:
hidden_files/MAH-016-QC-REPORT.md; reference:
hidden_files/MAH-016-GEOGRAPHIC-REFERENCE.md.

SMOOTHNESS ROUND (2026-12-08; user direction:
"everything should be made more smooth"). Profile
first: bench 41 calls/250,998 tris (over the 40
budget) — census showed lamp light-pools as 4
cell meshes at night, detail meshes already hidden
at bench framing; Traffic.update the CPU hotspot
(2,401 vehicles + 701 walkers, map mode had NO
focus so everything integrated/repacked every
frame); deserialize one 90-226 ms main-thread
block; labels ~0.97 ms/frame allocating per frame;
instanced buffers re-uploading whole capacity.
Built: lamp pools ONE InstancedMesh (all 986 kept,
-3 calls); distance-tiered traffic integration
(1/2/4; player focus quarter-rate beyond draw
radius, map mode tiered from view centre with
camera-scaled radii; behaviour grouping follows
tier; accDt/pendingDt so no sim time gained/lost;
drawing untouched, packed count identical;
crossing walkers full-rate, drawn walkers pack
every frame); packed-instance cache repacked
verbatim on tiered map frames (obstacle index fed
from cached pos/dir); partial packed-front buffer
uploads (markPackedUpdate); time-sliced deserialize
(12 ms slices, load + streaming) + AABB bounding
spheres; vehicle/walker geometry cache across
rebuilds; label scratch + still-camera skip; walker
scratch reuse. No content removed, no visual
change intended, MAH geometry/counts untouched.
Verification: typecheck/build clean (dist rebuilt);
915/915 tests (+7 smoothnessRound guards); bench
38/250,998 (budget 40/300k; same-session night
framing 41->38, tris identical); traffic CPU node
probe 5.90->4.47 ms/call min (-24%) map-tier,
packed 1,154 both modes; deserialize slice
90-226 -> 12-13 ms probe runs; labels 0.97->~0.01
ms; GLSL 0 errors color/mono/real/pixel; snapshot
721 trees byte-identical. Limits: VM SwiftShader
timings not real-GPU representative; Traffic
construction still one synchronous slice behind
the loading overlay; tiered far leader-clamp and
indicator/brake refresh on integrate frames only.
QC: hidden_files/SMOOTHNESS-QC.md.

OVERHAUL PHASE 1 (2026-12-08; Kanchanpur World overhaul
spec §15/§16/§21/§24: rendering, geometry, materials,
lighting, roads, environmental detail). Built:
city-wide micro-scatter geometry in the small-detail
LOD tier (detail-micro-stones cap 1,800 small stones,
detail-micro-litter cap 1,000 leaf-litter discs under
every mature tree, detail-micro-tufts cap 1,200
dry/green grass tufts; appended last on own rng
streams, existing placements byte-identical, off
carriageways/footprints); roads shader city-wide
aggregate stones, glossy tar-sealed cracks, centre
oil staining, puddle sheen spots (sky tint at grazing
angles), kerb-line weeds, sidewalk speckle; ground
shader earth stones/clods, dry straw flecks, seed
speckle, plaza aggregate; building shader plaster
micro-grain, hairline cracks, flat-roof gravel +
ponding sheen; real-mode asphalt puddle spots
(roughness 0.06, uWet-scaled) + tar seams; daylight
sun factor 2.7 -> 2.95 (night/cloud unchanged). All
parametric dressing, AA/distance faded, no invented
signs/landmarks, hand pumps/signboards/planting/
people/vehicles untouched, MAH-001..016 unchanged,
snapshot untouched. Verification: typecheck/build
clean (dist rebuilt); 923/923 tests (+8
overhaulPhase1 guards); bench same-session
38/250,998 -> 38/250,998 (budget 40/300k,
micro-scatter hidden at bench framing); unculled pin
re-baselined +30,400 documented (433,125 colour /
700,967 real). Limits: stylized Three.js ceiling, no
PBR maps/ray-traced reflections/photo-true facades,
micro-scatter hides past ~200 m. QC:
hidden_files/OVERHAUL-P1-QC.md.

OVERHAUL PHASE 2 (2026-12-08; Kanchanpur World overhaul
spec §1/§2/§5/§22/§23: human characters, animation,
player movement, collision, interaction). Built:
Nepali cast of 12 archetypes from FUry's character
sheet (hoodie youth, kurta woman, student + backpack,
schoolgirl uniform + tie, elder Dhaka topi + vest,
elder shawl + skirt, worker, jersey boy, floral girl,
police blue uniform, vendor apron, shopkeeper phone)
with age/height/build/pace/clothing/hair variety,
context pools (street/park/station/office/education/
residential/shopfront/group/seated/travel) and a
no-duplicate-in-area assignment window, deterministic
with no extra RNG draws (spawn positions/counts/
densities unchanged). Rigged cast wears merged
bone-anchored accessories (topi, kurta flare, uniform
skirt/tie, shawl, police cap/badge, apron, hood,
backpack, bags, phone, bun/ponytail) + additive
gestures (talk, phone-check, vendor, carry, greeting
wave) + elder stoop. Instanced crowd gains per-
instance aCast, 12 shader-collapsed accessory fins
(tags 20-31), elder stoop, archetype proportions/
pace/colours; Smoothness tiering/packed cache kept
(cache 20->21 floats). Interaction: NPCs notice the
player (head look 6.5 m, step aside, ease off),
contextual E-greet prompt inside 3.2 m, varied
archetype greeting + direction hint from real named
places only, NPC bodies solid on foot. Player: 1.60 m
eye with breathing/stride bob, Space jump, X crouch,
third-person archetype body; existing keys/modes kept.
Parametric dressing flagged; no invented businesses/
sign text/insignia; hand pumps/signboards/planting/
MAH-001..016/Phase 1/snapshot untouched. Documented
pin re-baselines: walker 66->114 / 70->118 tris,
hair verts 30->42, limb tags +20..31, eye 1.7->1.60.
Verification: typecheck/build clean (dist rebuilt);
942/942 tests (+19 overhaulPhase2 guards); bench
same-session 38/250,998 -> 37/251,334 (budget
40/300k); GLSL 0 errors colour/mono/real. Limits:
stylized Three.js ceiling, no motion capture/
photoreal faces/GTA claimed; gestures additive, not
authored clips. QC: hidden_files/OVERHAUL-P2-QC.md.

OVERHAUL PHASE 3 (2026-12-09; Kanchanpur World overhaul
spec §3/§4/§6/§7: vehicles, interiors, entry/exit,
driving physics). Built: per-kind drive profiles
(car/moto/tempu/bus/truck mass, wheelbase, accel/
brake curves, steering lock, roll/pitch/lean, RHD
seats) + road-surface grip table (asphalt..offroad
from OSM surface data); entry/exit/takeover state
machine (contextual F prompt, door opens, continuous
seating arc no teleport, G engine, V seat switch,
exit refused while rolling, occupant yields and
remains at the kerb — never vanishes); detailed
drivable models with interiors (dash, live cluster
needle, turning wheel, seats, mirrors, console/gear
selector, pedals, opening doors, working lamp
states; bus rows, truck cargo bed; tempu/moto ride
models) existing only for the player's vehicle;
first-person cockpit + passenger views with free
look, chase camera; Traffic nearestEnterable/
claimVehicle (claimed copy fades, never rejoins,
detailed model persists where left, re-enterable);
traffic flank shader micro-detail (rubbing strip,
crease, stone-chip band, +0 tris). Car profile
preserves pre-Phase-3 physics numbers; ride offroad
looser for surface consistency (documented).
Parametric dressing flagged; no invented badges/
plate text/emergency vehicles; hand pumps/
signboards/planting/people/MAH-001..016/Phase 1-2/
snapshot untouched; no pin re-baselines.
Verification: typecheck/build clean (dist rebuilt);
958/958 tests (+16 overhaulPhase3 guards); bench
same-session 37/251,334 -> 37/251,334 (budget
40/300k); shader variants 48/48 string-checked,
bench render no page errors. Limits: no rigid-body
sim/gears/damage (Phase 6)/vehicle audio (Phase 8),
NPC chauffeur + reactions Phase 5, static parked
set not enterable yet, no hands on wheel, GTA not
claimed. QC: hidden_files/OVERHAUL-P3-QC.md.

OVERHAUL PHASE 4 (2026-12-09; Kanchanpur World overhaul
spec §8/§9/§10/§11: building interiors, doors, keys,
furniture, object interactions). Built: enterable
buildings derived from real footprints (min-area rect,
fill >= 0.62, street front = side nearest a road;
house/shop/restaurant/office/school/hospital from data
kind/tags/archetype; temples/industrial excluded);
real interiors generated per building from width/depth/
floors (house sitting/kitchen/bedroom, shop counter/
shelves/store, restaurant dining/kitchen, office desks/
cabin, school classroom, hospital waiting/ward; upper
floors with stairs where height supports; hash-varied
palette/mirror/furniture so none generic-identical);
interior walls with real window openings, frames,
curtains, skirting, ceiling beams, tile seams, clock/
calendar; Nepali furniture (sofa/TV, beds, cupboards,
fridge, kitchen counter/stove/tap/water jar/gas
cylinder, shop shelves with goods, classroom desks,
ward beds, indoor plants, shoe rack, rugs); doors with
frame/handle/lock plate/step/planters/plain signboard
(no invented lettering), hinge animation + synthesized
creak/click sound hook, dark entry reveal so a door
never opens into a void; locked houses/offices (~1/6)
with a discoverable brass key by the door planter,
unlock/relock, door/object state persisted in-session
(world remembers, survives mode exit); E interactions
only when near (sit/sleep, TV, fan spin, lamp, cupboard/
fridge opening doors, tap, buy at counter with wallet);
interior life from the Phase 2 cast (shopkeeper behind
counter, browsing customer, family on sofa watching TV,
cook, student studying, teacher, health worker) with
activity animation, head-look and greeting wave on
entry; interior collision (walls/partitions/furniture/
occupants, chair is not a wall), stair ground height.
LOD: door assembly only within 30 m, full interior only
when opened/entered, disposed beyond 45 m — zero
city-wide cost outside; static interior merged into one
vertex-coloured mesh. Parametric layouts flagged (from
real footprints, not surveyed interiors); no invented
business names/sign text; hand pumps/signboards/
planting/people/MAH-001..016/Phase 1-3/snapshot
untouched; no pin re-baselines. Verification:
typecheck/build clean (dist rebuilt); 973/973 tests
(+15 overhaulPhase4 guards); bench same-session
37/251,334 -> 37/251,334 (budget 40/300k); no shader
changes, bench render no page errors. Limits: exterior
facade shader windows unchanged (real openings are on
the interior walls; from the street the door reveal
masks the solid facade), interiors are rect-derived so
complex footprints are not enterable, occupants are
low-mesh cast figures, no save-to-disk persistence
(Phase 6), GTA not claimed. QC:
hidden_files/OVERHAUL-P4-QC.md.

OVERHAUL PHASE 5 (2026-12-09; Kanchanpur World overhaul
spec §17/§18/§2: NPC intelligence, traffic simulation,
schedules, city life). Built: pure cityLife module
(identity/occupation/personality per cast member,
schedule phases night/morning/midday/afternoon/evening
from the world clock, activity plans per archetype —
students to school, shopkeepers/vendors at work, elders
park/temple, evening socializing, night home — and
destination choice from REAL named POI places only:
shops/schools/hospital/bus stops/temples/parks, never
invented); instanced crowd lives it (destination-guided
junction choices on the existing footpath graph, dwell
at destinations, indoor activities step inside and
emerge, bus-stop waiting, greeting memory with
destination line, horn/fast-vehicle look + step-back,
H honks while driving); rigged cast gets schedule
activity + greeting memory + horn reaction; bus/tempu
stop cycle (real bus places projected to paths,
parametric ~250 m shelter spacing on through roads
flagged, smooth stop-line profile, dwell scaled by
boarding, waiting walkers board and ride hidden, alight
at later stops, capacity pinned, claim releases
passengers); traffic contracts kept (lane discipline,
leader spacing/no-overlap, junction + crossing yield,
indicators before turns, kerb parking, density by
district/hour, no spawning in front of the player, no
traffic lights invented — no signal data). Smoothness
preserved: AI distance-tiered with existing tiers,
schedules re-evaluate on phase change only, no
per-frame allocation storms, populations pinned.
Parametric schedules/occupations flagged; hand pumps/
signboards/planting/MAH-001..016/Phase 1-4/snapshot
untouched; no pin re-baselines (bus/tempu door state
not opened — no door-panel geometry on those kinds).
Verification: typecheck/build clean (dist rebuilt);
990/990 tests (+17 overhaulPhase5 guards); bench
same-session 37/251,334 -> 37/251,334 (budget
40/300k); traffic CPU probe at caps (2399 vehicles/
701 walkers, focus) median 3.62 ms/update in node.
Limits: greedy junction wayfinding not full routing,
destination arrival at POI point not Phase 4 door,
passengers hidden not seated-visible, no rigid-body/
damage (Phase 6), GTA not claimed.
QC: hidden_files/OVERHAUL-P5-QC.md.

OVERHAUL PHASE 6 (2026-12-09; Kanchanpur World overhaul
spec §12/§19/§25/§27: damage, destruction, explosions,
emergency responses, persistent world states). Built:
pure damage module (collision speed/mass/zone-based
vehicle damage — scuffs, dented panels pushed in,
cracked whitened glass, broken lamps/mirrors, flat
tyres with grip loss + steering pull, engine damage
cutting power/top speed with smoke, fire only at
extreme damage, minor bump never destruction);
cinematic fictional explosion at zero health (flash,
fireball + debris pooled particles, shockwave ring,
persistent scorch + burnt wreck, NPCs flee, player
wakes unhurt at nearest real hospital place, wreck
repairable); traffic vehicles take light scuff states;
pedestrians dodge, fall safely and get up — people are
never injured; destructible crates/barriers (instanced,
2 draw calls) beside real market/shop places topple
with debris and respawn, buildings never destructible;
repair at real workshop/garage/fuel POIs or mechanic
surcharge, paid from wallet, ownership on repair;
wanted-state foundation (takeover/reckless/collision/
property/explosion heat, decay lying low, police patrol
car with flashing light bar pursues, stop = fine +
clear); inventory (phone/wallet/citizenship seeded,
keys/food/parcel, weight capacity, use/drop/pick up,
I overlay); optional delivery/taxi errands between
real named places (T, reward to wallet, free-roam
first); save/load 3 localStorage slots + new-game
reset (player, vehicle + exact damage + ownership,
doors/locks/keys/objects, inventory, wallet, wanted
heat, time of day, NPC greeting memory, errand, stats;
corrupt saves rejected; no reset on camera/area/mode
change). Parametric damage prices/heat/prop kerbside
offsets flagged; hand pumps/signboards/planting/
MAH-001..016/Phase 1-5/snapshot untouched; no pin
re-baselines (dispose test kept green by removing new
scene groups). Verification: typecheck/build clean
(dist rebuilt); 1008/1008 tests (+18 overhaulPhase6
guards); bench same-session 37/251,334 -> 39/251,442
(+2 instanced prop meshes, budget 40/300k); no shader
changes. Limits: one police car, no rigid-body debris
physics, traffic damage is tint+slow only, dropped
items/props session-only, GTA not claimed.
QC: hidden_files/OVERHAUL-P6-QC.md.

## Overhaul Phase 7 — Helicopter flight, cockpit, camera, physics (§13/§26)

Built on the existing player helicopter (lofted cabin, glazing,
skids, rotor blur discs, assisted tilt/momentum physics,
instrument cockpit). Flight model: engine start/stop (G) with
rotor spool up/down, ground effect within one rotor diameter,
translational lift, altitude power loss, wind drift (drag on
airspeed) with weathervaning, vortex-ring state with forward-
cyclic recovery, hover position-hold assist, skid gear
compression and run-on slide landings, touchdown classification
(gentle/firm/hard/crash) feeding accumulated airframe damage
that degrades lift/rotor target; full damage or in-flight
shutdown = autorotation with collective flare. Building impact:
slow scrape damages and bounces clear, fast impact crashes;
player wakes unhurt. Cockpit: added live VSI, rotor-RPM and
compass gauges + warning lamp (damage/vortex/engine-fail) to the
existing airspeed/altitude/attitude/telemetry panel; cabin
interior (4 seats, panel, cyclics, collectives) visible through
glazing. Cameras (C): cockpit -> passenger -> outside, drag
look-around with damped applied angles, subtle rotor/damage
vibration. Enter/exit: land and F steps out, helicopter stays
parked in the world with damage retained, F re-enters (also
restored on walk start). Rotor wash: dust ring near ground
(one Points cloud, flying only) and people step back from the
downwash via traffic hook; landing guidance in status (clear /
obstructed below). Wind is parametric dressing (light steady
breeze), not a weather claim; helicopter remains the approved
experience feature, neutral unmarked livery. One pin
re-baseline: explore.test.ts camera cycle now includes the
passenger seat. Hand pumps/signboards/planting/MAH-001..016/
Phase 1-6/snapshot untouched. Verification: typecheck/build
clean (dist rebuilt); 1020/1020 tests (+12 overhaulPhase7
guards); bench same-session 39/251,442 -> 39/251,442 (cockpit/
wash/interior exist only while flying); no shader changes.
Limits: flat-ground skid plane (no slope landings), no rigid
rotor-blade strike model, ambient circuit helicopter unchanged,
GTA/flight-sim fidelity not claimed.
QC: hidden_files/OVERHAUL-P7-QC.md.

## Overhaul Phase 8 — Weather, time, audio, optimization, comprehensive QA (§20/§14/§28/§30) — FINAL PHASE

Dynamic weather (`src/scene/weather.ts`): clear/cloudy/rain/heavy/fog/wind
states with smooth channel transitions, user cycle + auto evolution,
wet-ground accumulation/drying driving road sheen/puddle growth (real
mode uWet), lamp-pool wet boost, earlier lamps under dark weather, fog
distance scaling, wind-scaled crown sway (uWind; clear-day sway exact),
pooled camera-local rain (one Points draw, hidden when dry), NPC rain
pace + vehicle caution (traffic), wet driving grip/braking (car + ride
physics, dry numbers exact), helicopter wind from weather. Weather is
parametric experience dressing, flagged; real-weather feed still sets
cloud/rain. Layered synthesized audio (`src/scene/worldAudio.ts`):
engine RPM/load pitch, tyre roar + wet spray, rain/wind, rotor chop,
pooled spatial one-shots (horn/door/footsteps/collision/bird/dog),
interior muffling; same master toggle/volume as the ambient sound,
off by default, ambient levels untouched. Quality presets
low/medium/high/ultra/auto (`src/scene/qualityPresets.ts`) scale pixel
cap/floor, shadow resolution, scatter and traffic density.
Comprehensive QA + 20-criteria acceptance scorecard in
hidden_files/OVERHAUL-P8-QC.md. 1033/1033 tests (13 new guards).

### Kanchanpur World overhaul — completion summary

All 8 phases built in order, one round at a time: P1 rendering/
materials/lighting/roads/environment, P2 humans/animation/interaction,
P3 vehicles/interiors/entry/physics, P4 enterable buildings/doors/
furniture, P5 NPC schedules/traffic/city life, P6 damage/wanted/
inventory/errands/save-load, P7 helicopter flight/cockpit/physics,
P8 weather/audio/presets/QA. Tests 915 → 1033 across the overhaul;
bench held ≤40 calls / ≤300k tris throughout. Honest ceiling stands:
stylized Three.js — no photoreal faces/facades, no GTA claim; the
world is the maximum data-driven, individually-varied detail the
engine allows, geography invented nowhere.

### AREA-009 Residential South — Stage 3 AAA test area (2026-12-12)

MAH-013 already covered the roadmap's Stage 3 test items at area
scale (house, resident, bike, mango tree, late-afternoon sun), so
this round adds only the genuinely missing slice: a close-up
courtyard on ONE south-block plot (nearest the south-block lane
centroid, data-derived from the MAH-013 zone, no hardcoded
coordinates) — 24 small stones (0.08–0.22 m), 3 clay pots at the
gate-side wall base, a bucket at the hand-pump side (0.88 toward
the gate, the groundDetails pump point), 2 gate hinge positions
(y 0.5 / 1.5 m), one individual mango tree in the plot corner
farthest from the gate. Resident and parked bike are the existing
MAH-013 systems asserted near the plot (idler within 150 m at a
lane corner; bike rows in the built demo); no new person or
vehicle, no MAH-013 rebuild. Courtyard geometries merge into the
existing detail-residential-blocks mesh (`src/scene/poiDetails.ts`),
no new draw call; anchor/layout in `src/scene/residentialSouthTest.ts`.
Geographic reference areas/AREA-009-GEOGRAPHIC-REFERENCE.md (asset IDs
A09-*; no live Google Earth access used, recorded; south-block
local name UNVERIFIED). 1040/1040 tests (+7 residentialSouthTest),
bench 39/251,442 (budget 40/300k), GLSL 0 errors color/mono/real,
snapshot hash 167c4fb intact. Courtyard is data-gated: it derives
in the snapshot (27 south plots) / streamed world / larger demo
bbox, not in the small pinned demo bbox (0 south plots). QC in
hidden_files/AREA-009-STAGE3-QC.md. Agent clone only, queued for
push after overhaul rounds 61–64.

### AAA Stage 4 / A2 — close-up main character (round 66, 2026-12-12)

One archetype only: hoodieYouth (young man in a hoodie) —
residential-pool resident for AREA-009, sole user of the hoodie
rig (kurtaWoman's woman-casual template is shared with
schoolgirl), 62-bone rig with individual finger bones and
separate brow/eye materials. Fictional archetype, no identity
invented. Detail merged into the existing per-anchor accessory
meshes (head/chest gain face/clothing detail; two new merged
wrist meshes carry cuffs+hands on this archetype's bodies only,
~1.9k tris/body, bench unchanged): nose bridge/tip/base, lips,
ears, brow ridge, eyelid crease, hair fringe/side panels/
sideburns; ribbed collar, zip tape/teeth/pull, drawstrings
with aglets, shoulder/side seams, hem band, pocket stitching;
cuffs with stitch rings, palm mounds, knuckles, fingernails at
measured bind-pose finger spacing. Detail is authored in bind
space (measured rig: eyes dy +0.12, nose front dz -0.08,
wrist-to-fingertip 0.21 m) and oriented by the anchor bone's
rotation delta from bind (followBone), so it stays registered
through idle/walk/run/greeting. Material pass on this
archetype only: template metallic 0.4 plastic response removed
(cloth/skin/hair/eyes matte, two-tone footwear sole sheen).
Pose layer (src/scene/closeUpCharacter.ts, pure): breathing
~15/min at rest, idle weight shift + gaze, counter-phased arm
swing, swing-phase knee lift, ankle roll, run lean,
enveloped raise-and-wave greeting with slight bow; stride
rate exactly speed/nominal (no foot slide in range, wider
slow-creep floor than the shared cast clamp). Shared-infra
fix recorded: GLTFLoader strips bone-name dots (UpperArm.L ->
UpperArmL), so Phase 2 arm-gesture/wrist-anchor regexes never
matched; dot made optional, restoring intended gestures and
wrist accessories (bags/phone) for all archetypes — no other
archetype's geometry, colours or counts changed (test-pinned
<=140 accessory tris). Limits: no morph targets in the GLB
(no blink/lip-sync), footwear geometry not added (stride bind
pose makes foot-anchor registration unreliable; material pass
+ ankle roll instead), additive pose polishes authored clips,
not mocap. 1051/1051 tests (+11 aaaStage4Character), bench
38/243,890-244,008 (budget 40/300k; people outside bench
scene, buildMs/mainThreadMaxMs SwiftShader artefacts as
before), GLSL 0 errors color/mono/real, snapshot hash 167c4fb
intact, build clean. QC: hidden_files/AAA-STAGE4-CHARACTER-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-65;
snapshot tar hidden_files/round66-stage4-character-sync.tar.

### AAA Stage 5 / A7 — movement, animation, physics, interaction (round 67, 2026-12-12)

One system at a time, each with tests. (1) Foot placement /
ground contact: new pure `src/scene/groundContact.ts` —
grid-indexed `RoadGroundSampler` over the real road segments
(kerb blend past the carriageway edge, replaces the O(n)
per-frame road scan in Explore), `GroundContact` resolver
(step-up max 0.45 m, step-down snap 0.6 m, gravity fall +
single landing, stair-ramp feedforward so feet track at run
pace), slope pace/slide helpers. Player eye/walker now ride
the sampled ground (road/kerb/door step/interior floor/stair)
instead of flat y=0 outside; step-up beyond the limit blocks
in the walk collision query (overhead bridge decks ignored);
NPC feet follow the same sampler via `PeopleManager.groundAt`
wired in CityScene, with step-up refusal so nobody climbs a
deck from below. (2) Building door/entry timing: `DoorSwing`
in interiors.ts — latch pause, ease-in-out 0.8 s open / 0.62 s
close, soft latch, no overshoot; doorway collision only
passable once the panel has swung past 1.0 rad (was instant
on E); swing holds if the player stands in the arc; locked
attempt rattles the panel + locked sound/prompt; standing up
from a seat checks clear spots instead of teleporting into
furniture. (3) Vehicle entry/exit: exit opens the door fully
before the body moves (was simultaneous = panel clip);
`exitCandidates()` picks the first world-clear standing point
(door side, further out, other side, nose, tail), boxed-in
exit refused with reason and player stays seated; entry
refuses a blocked door side; yielding occupant steps
rearward clear of the swing/player path (phase-3 pin
re-baselined). (4) Collision edge cases: car wall/corner
sliding with swept axis checks (head-on bounce kept, narrow
wall cannot be tunnelled — both test-pinned); slope gravity
for car + ride (grade from road data; brake/handbrake holds
within surface grip, slides past it, flat = exact legacy);
rotor strike — disc ring probes at blade radius (4.58 m) +
tail rotor against obstacles/trees, strike classification/
damage/warning, "Rotor clearance low" pre-warning, ground
tip-strike in helicopter physics, crash above 11 m/s (explore
pin re-baselined to 'Rotor strike'); heli sweep sampling
tightened 1.5 m -> 0.9 m. People are never strike/collision
targets and never harmed. No new geometry/meshes/shaders;
hand pumps/signboards/planting/completed areas untouched.
1070/1070 tests (+19 aaaStage5Movement), bench 38/243,890
(budget 40/300k; buildMs/mainThreadMaxMs SwiftShader
artefacts as before), GLSL 0 errors color/mono/real,
snapshot hash 167c4fb intact, build clean. Limits: flat
town plane off-road (no terrain heightfield), slope landings
for the helicopter still flat-skid, no ragdoll/mocap/
soft-body, rotor strike is disc-probe based not per-blade.
QC: hidden_files/AAA-STAGE5-MOVEMENT-QC.md. Agent clone only,
NOT pushed — queued after rounds 61-66; snapshot tar
hidden_files/round67-stage5-movement-sync.tar.

### AAA Stage 6 / A1+A3+A4 — vegetation, terrain, weather, lighting + close-up materials (round 68, 2026-12-12)

(1) A1: new `patchCloseUpSurface` (visualPatches.ts) on every
merged detail mesh via poiDetails `addMerged` + serialize
re-apply — the flat-vertex-colour family (plot walls/gates,
shopfronts, courtyard props) now gets plaster/concrete grain,
blotch, hairline cracks, rain streaks, base grime; brick
mortar courses + per-brick tone; wood grain streaks; concrete
aggregate speckle. Vertex-colour classification only, no
invented signs/text; AA + 70 m distance faded, shader only.
(2) A3: seeded `mangoVariation` (crown/lean/tone/fruit 6-18)
for the AREA-009 mango, 60 seeds pairwise distinct; pooled
landscape mangoes get wider hash-derived width/squash/tone
variance with no extra rng draws (pinned totals preserved;
first rng-draw attempt shifted scatter -216 tris, reworked).
Test plot gains 6 wall shrubs, 10 grass tufts, 14 leaf-litter
patches under the canopy, 8 bare-soil courtyard patches
(separate rng stream, Stage 3 placement untouched); merged
planting now wind-sways (green vertices, uWind-scaled) like
instanced crowns already did. Signboards checked: none
evidenced at the test plot, none invented; corner shops and
plain junction boards unchanged; hand pumps untouched.
(3) A4: shared `visualUniforms.uWet` driven smoothed from
weather — colour/mono road puddles grow/shrink with wetness
(dry strength 0.8 -> 0.45 recorded), wet road/dirt darkening,
merged-detail wet darkening + grazing sheen; park lamp pools
now get the street pools' wet boost. Weather easing, wet
build/dry, umbrellas/NPC pace/lamp boost, fog/wind/auto
transitions, wet grip and dusk/night lighting balance all
test-verified. 1078/1078 tests (+8 aaaStage6Environment),
bench 38/244,810 (budget 40/300k; +920 wider mango crowns at
frustum edge; buildMs/mainThreadMaxMs SwiftShader artefacts
as before), GLSL 0 shader errors color/mono/real, pinned
433,125/700,967 unchanged, snapshot hash 167c4fb intact,
build clean. Limits: procedural tonal materials not photo
textures, parametric planting/fruit (UNVERIFIED per plot),
wet sheen not planar reflection, test plot data-gated.
QC: hidden_files/AAA-STAGE6-ENVIRONMENT-QC.md. Agent clone
only, NOT pushed — queued after rounds 61-67; snapshot tar
hidden_files/round68-stage6-environment-sync.tar.

### AAA Stage 7 / A5+A6 — sound, NPC, gameplay (round 69, 2026-12-12)

(1) A6: context-aware greeting composer (cityLife
`contextualGreeting`) — time-of-day/returning-memory head
(Shubha bihani/din/sanjh/ratri, feri bhetda, familiar face) +
one clause (weather rain/fog/wind beats place context beats
archetype flavour, romanised Nepali + English generic lines)
+ destination/errand talk naming only caller-supplied real
POIs (crowd schedule) or generic activity talk (rigged cast).
Wired into people.ts + traffic.ts; place-hint rule extracted
to nepaliCast `placeHintFor`; greetT=2.4 s gesture window set
same frame as the line (round-66 envelope sync); prompt
"E — greet the <label> · Namaste (they may share directions)".
NPC-to-NPC ambient greetings: 2.5 s throttled scan, one pair,
idle cast within 2.4 m turn to each other, same 2.4 s gesture,
45 s cooldown, gesture only. No dialogue tree claimed, no NPC
names/invented places. (2) Delivery errand polished end-to-end
(taxi shares it): amber objective marker on current real-POI
target (hidden/no draw call without errand), live HUD
(stage, action, POI, distance+compass, reward, minutes, T
cancel) in walk/drive/ride status, parcel in/out of inventory,
completion notice with wallet + errands-done, generous timer
(300+leg/2.2 s) with no-penalty failure, T cancel, validated
save/load (`restoreErrand`, corrupt dropped, legacy timer
re-derived). (3) A5: synthesized two-note cues only — greet
0.10 / pickup 0.12 / done 0.14 / fail 0.10, all below existing
0.22 one-shot level (collision 0.5 unchanged); ambient/layer
gains byte-unchanged, spatial falloff + master volume on top,
off-by-default/no-autoplay preserved. LISTEN-CHECK PENDING on
laptop — levels conservative until verified by ear.
1094/1094 tests (+16 aaaStage7Npc), bench 38/247,566 (2nd run
247,680; budget 40/300k; draw calls unchanged, triangle delta
vs round 68 is hour-dependent demo traffic; buildMs/
mainThreadMaxMs SwiftShader artefacts as before), GLSL 0
shader errors color/mono/real, snapshot hash 167c4fb intact,
build clean. Limits: one composed line not a dialogue tree,
ambient greetings gesture-only, marker is straight-line pin
not routing, timer not route-aware ETA, audio balance
unverified by ear. QC: hidden_files/AAA-STAGE7-NPC-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-68;
snapshot tar hidden_files/round69-stage7-npc-sync.tar.

### AAA Stage 8 — optimize + test the complete experience (round 70, 2026-12-12)

Full probes pinned in tests/aaaStage8Optimize.test.ts (+17):
save/load 3 slots + corrupt + legacy migration, camera
transitions (walk/drive cockpit-chase/heli cockpit-passenger-
outside/interior), vehicle entry/exit for every kind
(car/moto/tempu/bus/truck), interior doors/stairs/seats,
weather + quality-preset switching, errand/greet flows,
memory/dispose leak cycles (object counts), loading
time-slice yields. Bugs found and fixed: helicopter cockpit
leak (+231 objects/cycle) + dropped walker-body handle;
load/new-game from heli/drive left transport alive (walk mode
still flying); stale vehicle mesh on no-vehicle load and
undisposed repeated loads; parked car vanished when entering
another vehicle + undisposed replaced vehicle/occupant
subtrees; stair ground target oscillated +3.05 m mid-stair;
InteriorStore restore(null) kept previous game, NaN buyCount
crashed buy(), null building entries threw; inventory NaN
weight; invalid save slots minted orphan keys; legacy
pre-version saves rejected; 1e9 m player/vehicle/errand
coords; invalid weather state crashed update(), invalid
quality stuck; NaN time-slice budget never yielded; prop/
police material leaks, unbounded dropped items, pin/prop
GPU resources on dispose. Bench reclaim: pillars + pillar
caps merged into one unit-box InstancedMesh (per-instance
matrix+colour, identical boxes/tones/12 tris per instance,
colliders and real-mode concrete unchanged) — bench
38→37 draw calls. 1111/1111 tests (+17), bench 37/251,596
(2nd run 37/252,284; budget 40/300k; triangle delta is
hour-dependent demo traffic, pillar tris identical;
buildMs/mainThreadMaxMs SwiftShader artefacts as before),
GLSL 0 shader errors color/mono/real, snapshot hash
167c4fb intact, build clean. Limits: headless probes only,
no laptop visual/audio check (Stage 7 listen-check still
pending); parked-vehicle retention bounded at two detailed
meshes. QC: hidden_files/AAA-STAGE8-OPTIMIZE-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-69;
snapshot tar hidden_files/round70-stage8-optimize-sync.tar.

## Round 71 — Stage 9 AREA-007 NH01 corridor north (2026-12-12)
Geographic reference first (areas/AREA-007-GEOGRAPHIC-REFERENCE.md;
no live Google Earth used — MAH-009/015 studies + bundled data,
UNVERIFIED labelled). Roadmap items already covered: MAH-009
corridor + petrol (dark/rusty)/EV, MAH-015 canal bridge disc,
generic milestones. Genuinely missing slice built only:
junction-approach plain NH01 route markers (no lettering) +
B/W kerb blocks, verge stones, shoulder shrubs/grass, corner
trees — pure layout src/scene/nh01Corridor.ts from the MAH-009
zone, skip-guarded out of the MAH-015 disc, merged into
detail-mahendra-highway (no new draw call). Demo: 10 markers /
20 kerbs / 48 stones / 32 shrubs / 32 grass / 3 trees; snapshot
null. 1117/1117 tests (+6), bench 37/254,230 (budget 40/300k),
GLSL 0 errors color/mono/real, snapshot 167c4fb, unculled pin
+4,452 documented (437,577). QC: hidden_files/AREA-007-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-70;
snapshot tar hidden_files/round71-area007-sync.tar.

## Round 72 — AREA-010 fields / rural south + fish ponds (2026-12-12)
Geographic reference first (areas/AREA-010-GEOGRAPHIC-REFERENCE.md;
no live Google Earth used — catalogue/MAH-013/014 studies +
bundled data, UNVERIFIED labelled). Already covered:
landscape flat bund ribbons + water areas/waterways,
MAH-013 residential south, MAH-014 Gobralya paddy patches.
Genuinely missing slice built only: raised bund crests on
data farmland edges (southern-half gate, field no-sub),
pond-bank crests + reeds on pond-scale water areas
(aquaculture sub preserved in OSM/Overture pipelines),
channel/track edge dressing only where data lines adjoin,
bund stones/shrubs/grass/corner trees — pure layout
src/scene/fieldsPonds.ts, merged into
detail-residential-blocks (no new draw call). No crops,
signboards or hand pumps invented. Snapshot: 1 SW field /
80 bunds / 1 track / 0 ponds/channels; demo 30/48/32/32/2.
1124/1124 tests (+7), bench 37/258,142 (budget 40/300k),
GLSL 0 errors color/mono/real, snapshot 167c4fb, unculled
pin +3,848 documented (441,425 colour / 709,267 real).
QC: hidden_files/AREA-010-QC.md. Agent clone only, NOT
pushed — queued after rounds 61-71; snapshot tar
hidden_files/round72-area010-sync.tar.

## Round 73 — AREA-011 airstrip west (2026-12-12)
Geographic reference first (areas/AREA-011-GEOGRAPHIC-REFERENCE.md;
no live Google Earth used — docs/AIRPORT-SPAWN.md OSM/CAAN
verification 2026-11-29 + bundled data, UNVERIFIED labelled).
Runway evidenced (OSM way 27281293, ground, 30 m, endpoints
28.9568024,80.1475412 → 28.9646475,80.1456200; CAAN 17/35
884×30) but ~2.7 km west of snapshot bbox — absent from
snapshot/demo; deck + helicopter spawn strip already covered.
Genuinely missing slice built only: perimeter/approach detail
anchored only on a qualifying data runway centreline (wide
dirt path ≥300 m) — plain edge markers/threshold bars (no
lettering), parametric fence + plain gate/poles/signboard,
fence-line stones/shrubs/grass/trees — pure layout
src/scene/airstrip.ts, merged into detail-residential-blocks
(no new draw call). No buildings/aircraft/hand pumps invented.
Snapshot/demo empty; synthetic + evidenced-endpoint fixtures
prove activation. 1130/1130 tests (+6), bench 37/261,468
(budget 40/300k; demo delta is traffic variance, layout
empty), GLSL 0 errors color/mono/real, snapshot 167c4fb,
pins unmoved. QC: hidden_files/AREA-011-QC.md. Agent clone
only, NOT pushed — queued after rounds 61-72; snapshot tar
hidden_files/round73-area011-sync.tar.

## Round 74 — AREA-012 remaining outskirts (2026-12-12)
Geographic reference first (areas/AREA-012-GEOGRAPHIC-REFERENCE.md;
no live Google Earth used — catalogue/MAH studies + bundled
snapshot/tiles, UNVERIFIED labelled). Residual area defined
by exclusion from data, no village names/buildings invented:
named corridors, NH01 (AREA-007), riverfront, residential
south, south fields/ponds (AREA-010) and airstrip (AREA-011)
already covered unmodified. Genuinely missing slice built
only: verge micro-detail on unnamed low-density
(<=8 buildings/60 m) residential/service/path samples within
35 m of data open land (farmland/orchard/vineyard, forest,
scrub/meadow/wetland; south-half farmland skipped as
AREA-010's) — plain kerb blocks/marker posts, <=4 plain
signboards (no lettering), wall stubs + plain gates only at
data barrier endpoints, verge stones/shrubs/grass/trees on
the open-land side — pure layout src/scene/outskirts.ts,
merged into detail-residential-blocks (no new draw call).
No hand pumps added (none evidenced; existing kept).
Snapshot: 36 samples/10 roads, 36 kerbs/18 markers/4 signs/
48 stones/32 shrubs/32 grass/6 trees, 0 walls/gates (no
barriers in snapshot); tiles e32/n0/ne8/nw49/s1/se27/sw59/
w17 samples; demo empty. 1136/1136 tests (+6), bench
37/264,118 (budget 40/300k; demo delta is traffic variance,
layout empty), GLSL 0 errors color/mono/real, snapshot
167c4fb, pins unmoved. QC: hidden_files/AREA-012-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-73;
snapshot tar hidden_files/round74-area012-sync.tar.

## Round 75 — AREA-006 campus/maidan (2026-12-12, final Stage 9)
Geographic reference first (areas/AREA-006-GEOGRAPHIC-REFERENCE.md;
no live Google Earth used — catalogue/MAH-012 study +
bundled snapshot/tiles, UNVERIFIED labelled). MAH-012
correction: huge maidan is FWU/Multiple Campus, NOT
Science Campus; catalogue dirt cricket pitch not observed;
Pradip's FWU on main not duplicated/invented. Already
covered unmodified: campus.ts band, MAH-012 corridors/
football markings/frontages. Missing slice only:
campus/maidan edge micro-detail at the
Science-Campus-named data anchor (Multiple/FWU excluded;
200 m gate keeps FWU pitch out) — plain kerbs/benches/
signboards (no lettering), goalposts only on data
sub:'pitch' maidan, wall stubs + plain gates only at data
barrier endpoints, edge stones/shrubs/grass/trees along
data campus paths (path/service <=9 m, <=140 m) and a
qualifying grass maidan ring (>=4,000 m2, <=200 m) — pure
layout src/scene/campusMaidan.ts, merged into
detail-residential-blocks (no new draw call). No poles or
hand pumps added (none evidenced; existing kept).
Snapshot + FWU south tile empty; SE tile anchor
"Siddanath Science Campus" [sic]: 7 path samples/1 road,
7 kerbs/4 benches/2 signs/14 stones/7 shrubs/7 grass/
3 trees, 0 goals/walls/gates, no maidan in-tile; demo:
anchor + 8,100 m2 grass maidan, 12 kerbs/8 benches/
2 walls+gates (demo barriers)/24 stones/12 shrubs/
12 grass/4 trees. 1143/1143 tests (+7), bench
37/268,014 (budget 40/300k; was 37/264,118), unculled
pins re-baselined +2,512 (443,937 colour / 711,779 real),
snapshot 167c4fb. QC: hidden_files/AREA-006-QC.md.
Agent clone only, NOT pushed — queued after rounds
61-74; snapshot tar hidden_files/round75-area006-sync.tar.
Stages 4-9 (rounds 66-75) now built in agent clone;
pushes queued 61-75; merge conflicts 11; audio
listen-check pending (roadmap status updated).

## Round 76 — Swim + climb/mantle/vault (2026-12-12, Master Directive)
Audit first (KANCHANPUR-WORLD-MASTER-DIRECTIVE-AUDIT.md): no
swim/climb existed (grep-verified). Pure module
src/scene/swimClimb.ts + append-last wiring in explore.ts,
worldAudio 'splash' cue, CityScene hook. Swim only in water the
scene already draws: kind:'water' polygons (ponds, depth by
mapped area) + non-intermittent waterway ribbons (Mahakali
river/canal/stream, depth by mapped width, flow = data line
direction, same speed rule as landscape shader); intermittent
dry beds excluded; no new water invented. Walk->wade->swim by
depth with hysteresis, swim 1.55/2.15 m/s (slower than walk/run),
surface bob, prone body pose + procedural arm stroke, gentle
current push (always escapable, no drowning), exit by shallowing
banks or mantle over a low bank fence/railing, pooled splash
particles (1 draw call only while alive, hidden in bench) +
synth splash cue, chase camera never under surface, bridge
decks/interiors stay dry, NPCs/vehicles untouched. Mantle/vault
(Space, edge-triggered, prompt shown) only over existing low
colliders 0.35-1.25 m (park fence 0.9, railing 0.95, benches/
bollards): thin + landing-clear proven via full collision query;
1.7 m park wall/buildings/trees refuse; running vault <=0.8 m.
Ladder volumes generic + tested, NONE placed (no ladder
evidenced/modelled in data — UNVERIFIED); tree climb not
registered (tall trunk colliders, canopy, no platform data —
would float); mapped barrier walls/fences have no collision
(pre-existing, not changed this round). 1160/1160 tests (+17
swimClimb), bench 37/286,630 (budget 40/300k; was 37/268,014,
tri delta = hour traffic variance, no new geometry), GLSL 0
errors color/mono/real, snapshot 167c4fb, pins unmoved.
QC: hidden_files/MASTER-R76-SWIM-CLIMB-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-75;
snapshot tar hidden_files/round76-swim-climb-sync.tar.

## Round 77 — Jet/aircraft system (2026-12-12, Master Directive)
Audit gap §6: only airstrip geometry existed (AREA-011, OSM
runway 27281293, 17/35, 884x30 m ground) plus an arcade
airborne jet spawn. Now operational fixed-wing aircraft as an
experience feature like the helicopter: two neutral-livery
aircraft parked beside the real strip (light prop trainer +
small jet, class chosen by walking to it; no airline, terminal,
hangars, taxiways or airport buildings invented), enterable
with F, G engine, cameras cockpit/chase/outside. Pure flight
model src/scene/aircraftPhysics.ts: throttle lever + engine
spool lag (jet slower), lift/drag vs airspeed, stall break +
warning, pitch/roll/yaw with surface authority scaling by
airspeed, coordinated turn, ground roll/steering/brakes on
dirt, rotation at Vr, flare, touchdown gentle/firm/hard/crash,
retractable gear with drag + gear-up damage, wind + weather
turbulence, IAS/altitude/VSI. Detailed merged-static exterior
(aircraftModel.ts: moving ailerons/elevator/rudder, spinning
prop + blur / jet intake + exhaust glow, nav/strobe/beacon,
gear legs/wheels), live cockpit (aircraftCockpit.ts: IAS, alt,
VSI, attitude, heading, throttle, gear lamps, stall lamp,
canvas flight data), synth prop/jet engine cue (worldAudio,
conservative, not listen-checked), damage mirrored into the
Phase 6 damage system, swept wingtip/nose/tail collision,
runway alignment guidance in the status line. Jet button now
travels to the airstrip and starts parked (never airborne).
1178/1178 tests (+18), bench 37/287,090 (budget 40/300k),
GLSL 0 shader errors color/mono/real, snapshot 167c4fb, pins
unmoved. QC: hidden_files/MASTER-R77-AIRCRAFT-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-76;
snapshot tar hidden_files/round77-aircraft-sync.tar.

## Round 78 — Vehicle completion (2026-12-12, Master Directive)
Audit first: bus/truck were already enterable/drivable via
traffic (nearestEnterable + per-kind profiles + detailed
interiors/speedometer); gaps were SUV/pickup variant lost on
claim (kind collapsed to 'car'), no emergency kind, gearbox
implicit, no exhaust, indicators auto-only, no hazard, no
headlight cone, no ownership/locking/theft distinction, no
buy/rent, no trunk. Now 8 drive kinds (car/moto/tempu/bus/
truck/suv/pickup/emergency): traffic car variants 1/2 claim
as pickup/SUV with distinct silhouettes (open bed, tall wagon
roof rails/steps), handling (mass/wheelbase/steering lock/
braking/turning circle/roll) and interiors; emergency is a
plain-marked SUV derivative (light bar + plain stripe, no
agency name/livery invented; no emergency traffic fleet
evidenced, none added; police pursuit now uses the model).
Sports/supercar deliberately skipped (no traffic model, not
believable common in Mahendranagar — ground truth). Pure
src/scene/vehicleSystems.ts: per-kind powertrain table,
automatic gearbox (shift points, kickdown, P/R/N/D/M selector
with interlocks, manual [ ] override), RPM model driving tach
needle + gear lamp/selector lever + per-kind synth pitch +
shift cue, exhaust emission (cold-start vapour, diesel smoke
under load) into the pooled DamageFx points, indicator/hazard
blink + click cue (Q/E/Y, auto-cancel), suspension corner
travel + heave/pitch/roll, headlight SpotLight cone at night
(player vehicle only), ownership title (locked/key/rent
expiry/trunk), theft legality + heat (forced 60 + alarm,
takeover 45, unlocked theft 35, own/passenger legal; nobody
harmed), buy/rent at real workshop/garage POIs (O catalogue,
Enter rent 24h, Shift+Enter buy; bus/truck/emergency
rent-only; key in inventory; title persists in save), trunk/
tailgate/luggage-door open-close + capacity model for R79.
1198/1198 tests (+20 vehicleSystems; one Stage 8 entry test
updated to isolate entry from the new theft pursuit), bench
37/286,166 (budget 40/300k), GLSL 0 errors color/mono/real,
snapshot 167c4fb, pins unmoved.
QC: hidden_files/MASTER-R78-VEHICLES-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-77;
snapshot tar hidden_files/round78-vehicles-sync.tar.

## Round 79 — Looting / interaction / economy (2026-12-12, Master Directive)
Audit first: inventory (phone/wallet/citizenship/keys/food/
parcel, 18 kg, I overlay), interior buy/sit/TV/fan/lamp/
cupboard/tap, delivery errand + money hooks (R69), vehicle
trunk capacity hook (R78), buy/rent vehicles at workshop POIs,
wanted/fines and 3 save slots all existed and were reused, not
rebuilt. Gaps were container search, trunk/glovebox contents,
pick up/drop/carry/throw/give, sell, shop hours and one
exploit-proof economy. Pure src/scene/lootEconomy.ts:
deterministic seeded container contents (food/money NPR/
tools/keys/parcel by container id, looted state persists in
save, never farmable), permission classes (own/abandoned/
public permitted; occupied homes/shops = stealing, wanted
heat only when witnessed, clear prompt text), hold-to-search
with progress/cancel (tap E keeps interact/greet), atomic
item transfers (inventory/trunk/glovebox, kg+litre caps, no
duplication), carry (visible in hands, slower pace, heavy
>=4 kg blocks drive/swim/climb), throw light items, give
food/drink/found parcel/Rs 50 to NPCs with reactions, buy/
sell catalogue at real shop/restaurant counters and workshop
POIs (real names only, generic goods, sell value always below
buy price, insufficient-funds and pack-weight checks, shop
hours tied to the world clock), wallet earn/spend caps,
unified prompt priority. Explore wiring: hold E search
(interior cupboard/wardrobe/fridge/drawer/shelf/crate, outdoor
public crates, parked-vehicle glovebox), J/Shift+J catalogue +
Enter confirm, P pick up/drop/take-from-trunk, Shift+P store
in trunk, Z throw, M/Shift+M give, J glovebox while driving,
world pick-up items beside real market/shop places (one
instanced mesh, walk mode only), loot state in save slots,
inventory overlay shows trunk/glovebox/stats.
1214/1214 tests (+16 lootEconomy), bench 37/283,854 (budget
40/300k), GLSL 0 errors color/mono/real, snapshot 167c4fb,
pins unmoved.
QC: hidden_files/MASTER-R79-LOOT-ECONOMY-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-78;
snapshot tar hidden_files/round79-loot-economy-sync.tar.

## Round 80 — Complete game systems: menus/settings/character/map/missions/events/progression/game-over (2026-12-12, Master Directive)
Audit first: HUD/overlays, inventory I, 3 save slots, quality
presets, compass/navigation, location pin, errands (delivery/
taxi T), wanted, weather/time controls and help lines all
existed and were reused, not rebuilt. Gaps were main/pause
menus, settings UI, character creation, map/minimap, missions
framework, world events, progression, game-over flow and input
remapping. Pure src/scene/gameSystems.ts: settings sanitize +
legacy migration (quality/colour/sound keys), remap with
conflict refusal + reset (defaults = old hardcoded keys),
character profile (12 Nepali cast archetypes, clothing colour
variants, name), progression (XP/level, driving/flying/
swimming/trading skills with small reward/swim-pace effects,
unlocks that never lock free roam), stats, missions (tutorial
chain + delivery/taxi, visit real temple/park/market/bus
places, help NPC, repair, buy/rent vehicle, trade, swim
Mahakali, helicopter/aircraft, timed long haul; accept/track/
abandon/complete/fail, rewards money+XP), world events
(market busy hour, bus arrival, rain warning, police patrol,
generic gathering at a real temple/park — no festival name or
date claimed; banner + visit objective + NPC reaction hook),
unified recovery rules (crash/explosion/hard landing -> real
hospital, arrest -> police station; fee, time advance, vehicle
waypoint; nobody harmed), menu state machine, map projection
math, save migration (old saves load with defaults). Wiring:
main.ts DOM menus (main on load over the paused world,
Continue/New Game slot+overwrite confirm/Load/Settings/How to
Play/Credits; pause Esc, P outside walk mode since P is pick
up on foot; Resume/Save/Load/Map/Missions/Wardrobe/Settings/
Quit), settings functional+persisted (quality, colour, FOV,
render scale, shadows, master/effects/ambient volumes + mute
wired into worldAudio/ambientAudio with defaults unchanged —
no music system exists so no music slider is faked, camera
sensitivity, invert Y, HUD toggle, prompt size, remapping),
full-screen canvas map from loaded road/POI data (cached
layer, pan/zoom, click waypoint, player/north/mission/event
markers) + corner minimap (north-up/rotating toggle) +
distance/bearing HUD, objective/event/level HUD, game state
in save slots + local profile. CityScene.gamePaused freezes
clock/NPC/traffic/weather (dt=0, rendering continues behind
menus; verified frozen headless), render-scale/shadows
setters, police place pool, event NPC reaction. Explore:
Escape asks for pause instead of exiting, uiPaused key
freeze, physical->canonical key translation, look
sensitivity/invert/FOV, swim skill pace, archetype body,
respawnAt recovery, arrest settles at nearest real
police/office place, explosion/arrest recovery hook. Old
settings dialog superseded and removed. Menus/HUD hidden in
bench (DOM/canvas only, no draw-call change).
1238/1238 tests (+24 gameSystems), bench 37/281,098 (budget
40/300k), GLSL 0 errors color/mono/real, snapshot 167c4fb,
pins unmoved.
QC: hidden_files/MASTER-R80-GAME-SYSTEMS-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-79;
snapshot tar hidden_files/round80-game-systems-sync.tar.

## Round 81 — Weather/audio completion: thunderstorm, wind/cloud movement, dynamic synth audio (2026-12-12, Master Directive)
Audit first: weather.ts (clear/cloudy/rain/heavy/fog/wind,
eased transitions, wetness/puddles, NPC/traffic/heli effects),
worldAudio.ts + ambientAudio.ts (spatial synth, R80 settings
volumes), sun/nightLights, R77 aircraft + R78 vehicle audio
cues all existed and were reused. Gaps: no thunderstorm/
lightning/thunder, cloud movement minimal, no gust model, no
reverb/cabin/roof-rain/spray/squeal/servo/stall cues, no flaps.
Built: storm state (heavy rain + gusting wind; manual cycle
extended, auto-cycle rare escalation from heavy only, decays
through heavy/rain; NO snow — Terai), photosensitivity-safe
lightning (single capped pulse FLASH_PEAK_CAP 0.35, strikes
>=3.5 s apart, sky-dome uFlash + hemisphere lift), thunder
events delayed by distance/343 with bearing pan, lamp power
dip after near strikes, NPC shelter pace + storm greeting,
extra traffic caution, stronger swim current, heli/aircraft
turbulence + STORM TURBULENCE status warning. Deterministic
gust model + veering wind direction drive heli wind, rain
slant, uWind sway amplitude (trees/grass/signboard planting;
R83 deepens vegetation), pooled instanced cloud layer (48
soft puffs, one draw) + drifting ground cloud-shadows (one
draw), gust dust/leaves Points in strong dry wind — all lazy
and hidden on a clear day so the bench is untouched; no
volumetric claim. Dynamic synth audio (conservative, ambient
defaults untouched, R80 master/effects/ambient + mute
respected, NOT listen-checked): distance-delayed thunder
rumble + near crack, gusting wind with interior/exterior
exposure, rain-on-roof patter indoors vs open rain, cabin
muffling + rumble, gear/flap servo cue (flaps added: B cycles
0/50/100%, transit, lift/drag/stall-speed effect), stall-
warning tone, tyre squeal (dry slip) + wet spray, puddle/
wading footsteps, generated-impulse convolver reverb (wet by
interior/cabin state, built once). No fake speech: NPC
greetings stay non-verbal blips.
1257/1257 tests (+19 weatherAudio), bench 37/276,970 (budget
40/300k), GLSL 0 errors color/mono/real, snapshot 167c4fb,
pins unmoved.
QC: hidden_files/MASTER-R81-WEATHER-AUDIO-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-80;
snapshot tar hidden_files/round81-weather-audio-sync.tar.

## Round 82 — NPC completion: drive/park, enter/exit buildings, work routines, event reactions (2026-12-12, Master Directive)
Audit first: cityLife schedules to real POIs, people cast/
greetings/memory/ambient pairs, traffic driving + bus/tempu
boarding + kerb-parking cycle, interiors occupants + DoorSwing,
R81 storm pace/greeting, R80 world events, wanted/police all
existed and were reused. Gaps: NPCs did not drive their own
vehicles to a destination and go in, door use was player-only,
work routines were activity labels, storm reaction was pace
only, event reaction was a horn look.
Built: pure src/scene/npcLife.ts (seeded day plans home ->
commute -> work -> break -> social -> home; 14 archetype jobs
tied to real POI kinds — shopkeeper/vendor/teacher/student/
health worker/patient visitor/office/farmer local fields/bus
driver/conductor/police/mechanic; commute modes with drivers a
minority; explicit state machine drive/park/exit/door/inside/
work/return; priority reactions shelter/hurry/flee/gather-watch/
step-aside/attend/flee-and-call; shelter choice indoors before
awning from real places only; door/parking/queue/group/social
rules; interior presence by role+hour; route sanity, stuck
recovery, distance-tier budgets and hard caps; no LLM-per-NPC).
Traffic wiring: capped owner-driver trips (<=24) link walkers
to their own car/moto/tempu — normal traffic discipline, kerb
park near a real workplace place, door pause, exit, walk in,
dwell/inside, return, board, drive on; theft releases the
driver fleeing (wanted heat is the existing offense, nobody
harmed/fights). Day-plan activities (bus commuters queue at
local stops and board nearest-first), destination-headed
footpath navigation, thunderstorm shelter routing to real cover
(capped 80, held inside until clear, released to schedules),
world-event attendance (capped 12), police-chase step-aside,
danger flee + gather/watch ring, stuck repath (teleport only
out of view). People cast: job/work-phase gestures, event
turn/chat, watch ring. Interiors: occupants present by role+
hour (shopkeeper counter hours, customers browse + counter
queue, office desks, students), counter/wait arm animation,
InteriorStore.npcUseDoor; explore ambient NPC door use at the
nearest enterable building in open hours (capped 1, shared
DoorSwing, never locked/player's building). CityScene event
reaction routes crowd + cast; police poll steps pedestrians
aside. Rain umbrellas not added (instanced walker has no clean
umbrella model; hurry/shelter instead, recorded in QC).
1280/1280 tests (+23 npcLife), bench 37/267,326 (budget
40/300k), GLSL 0 errors color/mono/real, snapshot 167c4fb,
pins unmoved.
QC: hidden_files/MASTER-R82-NPC-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-81;
snapshot tar hidden_files/round82-npc-sync.tar.

## Round 83 — Environment interactions: footprints, tire marks, mud/dust, splashes, destructibles, vegetation wind (2026-12-12, Master Directive)

Audit: groundDetails stones/litter/tufts + plot pots, wet/puddle
sheen (uWet), vehicle damage + window crack whitening (damageFx),
R76 swim splash pool, R78 exhaust points, R81 uWind crown/merged
sway, instanced vegetation, prop colliders, Phase-6 crate/barrier
toppling and rotor-wash dust existed and were reused. Gaps: no
footprints/tire marks, no dust/mud/puddle spray, no rain ripples,
destructibles were two kinds with instant topple and unconditional
heat, vegetation sway had no travelling gust/crop wave, tufts did
not sway, fixed-wing had no wash dust.
Built: pure src/scene/envInteractions.ts (ground classification
from data surface + wetness; gait tracker with left/right
alternation, wet-sole prints after water/mud, depth by ground;
LRU footprint pool cap 600 fading, rain washes faster; slip model
brake/handbrake/cornering/wheelspin + per-wheel tire segment pool
cap 1400, skid on hard ground darker when wet, continuous tracks
on dirt/soil/sand/grass, field mud carried onto road, minutes-long
persistence; dust/mud-spray/puddle-spray/foot-dust rates; mud coat
builds on wet soft ground, rain washes off, body tint; rain ripple
pool; one pooled particle cloud dust/mud/spray/leaf/debris;
destructible state machine crate/pot/cone/bollard/signPole/barrier/
awning/fence/haystack/bush/tree with bend/shatter/topple/collapse/
shake, impulse tumble + bounce + settle, respawn, witness-only
heat, buildings/temples/heritage/hand pumps protected; gust wave /
sway amplitude / leaf-fall pure mirror) + EnvFx renderer (2 instanced
decal draws + instanced rings + 1 Points, all hidden while empty,
explore mode only). Explore wiring: player prints gait-tied,
wading splash per stride, NPC prints from capped nearby traffic
walkers, per-wheel marks + spray + mud tint for drive/race/ride
kinds (car/bike/bus/truck/tempu/moto), prop set extended beside the
same real market/shop places (plain sign boards, no invented text),
walk/ride/drive hits, helicopter wash lifts leaves/dust, prop/jet
wash dust added, rain ripples + gust leaves around player, reset
on save load/new game/stop. CityScene: rain/wind/gust feed, witness
hook, NPC step feed, dirt footstep audio on soft ground. Shaders:
travelling gust wave + storm lean/flutter in patchCrownSway,
crop-wave band in patchCloseUpSurface, micro-tufts now sway —
uniform-only, zero new draws in map mode.
1303/1303 tests (+23 envInteractions), bench 38/262,932 (budget
40/300k; +1 call vs R82 within hour-dependent demo variance,
triangles down), GLSL 0 errors color/mono/real, snapshot 167c4fb,
pins unmoved.
QC: hidden_files/MASTER-R83-ENV-INTERACTIONS-QC.md.
Agent clone only, NOT pushed — queued after rounds 61-82;
snapshot tar hidden_files/round83-env-interactions-sync.tar.

## Round 84 — Milestone 10: optimize + test complete experience (2026-12-12, Master Directive final round)

Full-experience QA, no new feature scope. Probes (headless +
pure, tests/finalQa.test.ts +27): menus/settings/remap/pause,
missions/events/progression, map/waypoint, save slots 1-3 +
legacy/corrupt migration, every vehicle kind gearbox/
indicators/trunk/lock/theft/buy/rent, helicopter takeoff +
gentle landing, prop+jet rotation/gear/flaps, swim enter/exit,
mantle, ground contact, every weather state incl. storm
strikes within flash cap, NPC day plans/shelter/reactions,
economy/venue hours/containers, audio gains bounded/silent
at rest (levels unchanged, listen-check still pending),
quality presets low->ultra, footprint/destructible pool soak,
CPU soak. Headless preview flow: boot/menu, 5x walk
start/stop cycles with scene object/geometry/material counts
identical (496/479/155), resize, GLSL 0 errors color/mono/
real, no page errors (one external tile ERR_TUNNEL in demo
flow, network proxy, not app code).
Defects fixed (11): destructible prop group rendered in map
mode/bench despite explore-only design (hidden until start,
hidden on stop — bench 38 -> 35 calls, content unchanged
while exploring); NaN wallet bought/rented a vehicle free;
NaN/negative inventory qty/weight bypassed capacity and
poisoned weight, negative remove grew stacks; NaN transfer
qty corrupted both stacks; NaN skill xp -> NaN level/bonus/
swim pace; NaN impact speed/mass poisoned vehicle health/
repair cost, negative/NaN dt healed burning vehicles and
poisoned wanted heat; NaN recovery wallet/fine -> NaN fee;
unknown menu action returned undefined; NaN spatial pan;
tire-mark wheel-chain map unbounded under unique keys
(capped 64); unknown NPC archetype crashed day plans.
Performance: bench 35/258,262 (was 38/260,860 baseline this
round; gate 40/300k, headroom reclaimed past the <=37
target, no content removed). Node profile (shared VM):
Traffic ctor ~119 ms, traffic.update ~7.4 ms/frame at
2,401 vehicles + 692 people, heap +0.2 MB post-GC over
3,600 updates (no leak); env/weather/NPC soak cheap.
Loading slices: deserialize 12-65 ms, traffic constructor
222-498 ms in SwiftShader VM (pre-existing, hour/load
variance; slicing the 5k-line Traffic constructor was judged
too invasive for a QA round and is recorded, not claimed).
Package: npm run build clean, dist 37,016,004 bytes (36 MB),
preview boots. 1330/1330 tests (+27), typecheck clean,
GLSL 0 color/mono/real (35 calls each; 258,262 / 258,262 /
644,963 tris), snapshot 167c4fb, pins unmoved.
QC: hidden_files/MASTER-R84-FINAL-QA-QC.md — QUALITY
INSPECTION complete. FULLY COMPLETED not claimed (audio
never listen-checked, no GPU/laptop play check, traffic
constructor slice + buildMs remain VM artefacts over the
timing budgets, engine ceiling stands: no photoreal/GTA/
UE5 claim). Agent clone only, NOT pushed — queued after
rounds 61-83; snapshot tar
hidden_files/round84-final-qa-sync.tar. Audit final status
appended in goal files/ (not in repo tar).

## Round 85 — Realism uplift: VEHICLES (2026-12-12)

User order: every vehicle that exists must look realistic.
Higgsfield is NOT available (no connector/skill) — in-engine
procedural uplift used instead; no Runway/Krea/FLUX asset used.

Audit (grep src/scene): traffic moto / car (sedan, pickup, SUV,
microvan variants) / bus / truck / bicycle / tempu; drive car /
moto / tempu / bus / truck / SUV / pickup / emergency; ride
tuktuk (=tempu) / bike (=moto); station coach / minibus / van
(scaled bus geometry); parked car variants; ambient + player
helicopter; prop + jet aircraft. No tractor exists in code —
none invented. Helicopter/aircraft audited OK (rounds 63/77
detail), not reworked.

Uplift: (1) traffic/parked/station shader (applyVehicleDetail,
zero triangles/draw calls): seeded second hash variation (paint
value/hue, glass tint, dirt streaks, tyre wear, rim style),
DRL strips, projector rings, fog lamps, plain plate recesses,
bumper seams, rear reflectors, B-pillars, rear defroster +
high brake light, chrome glazing edge, bus luggage doors +
side markers, truck side-guard + cargo ribs, tempu panel seam
+ bench, moto knee-pad/chain, bicycle chain/chainring, wheel
sidewall ticks/valve/chevron tread. (2) player drive models:
tread blocks, sidewall rings, valve stems, mudflaps, DRL/
projector/fog/reflector, plate recesses, character crease,
window trim, door shut lines, exhaust bore, seat stitching.
(3) ride tempu/moto: tread/disc/caliper, indicators, plain
plates, mudflaps, chain, tank pad, bench/canopy trim.
Plates plain, no invented brands/liveries/text. People and
hand pumps untouched.

Verify: typecheck clean, 1336/1336 tests (+6 realismR85Vehicles),
build clean (dist 37,037,486 B), bench 37 calls / 269,262 tris
color this hour (gate ≤40/300k; R84 recorded 35/258,262 at a
different hour — traffic density is hour-dependent and R85 adds
zero traffic geometry), snapshot hash 167c4fb intact.
QC: hidden_files/REALISM-R85-VEHICLES-QC.md — QUALITY
INSPECTION complete. FULLY COMPLETED not claimed. Agent clone,
NOT pushed — queued after rounds 61–84.

## Round 86 — Realism uplift: CHARACTERS (2026-12-12)

User order: everything more realistic. Higgsfield is NOT
available (no connector/skill) — in-engine procedural uplift
used instead; no Runway/Krea/FLUX asset used or claimed.

Audit: 12 Nepali cast archetypes (nepaliCast.ts) on rigged
GLTF bodies (humanModel/people), instanced crowd walkers
(traffic aCast), player body (explore), helmeted moto rider +
bicycle rider (traffic shader) and ride-model rider
(rideVehicles). Round 66 close-up detail covered hoodieYouth
only; the other 11 archetypes had token accessories (≤140 tris).

Uplift: (1) new castRealism.ts — per-archetype profiles
(face/hair/clothing/gait/breath/greeting) + seeded per-instance
variation (skin ramp paired hex/multiplier, hair colour/style,
height/build, accent, glasses/watch/bangles/bindi/moustache/
towel/beads/necklace, phase; age gates; neighbours differ).
(2) humanModel: every archetype gets face detail (nose/lips/
mouth line/ears/brow ridge/eyelid/under-eye/cheek+chin shading,
elder wrinkles, seeded glasses/moustache/bindi/earrings), hair
styles (fringe/side-part/crop, ponytail length+tie+ribbon, bun+
wrap+pin, covered side hair), both hands (cuffs/sleeve bands,
palm+thumb mounds, knuckles, nails, finger shading, watch/
bangles/beads/wristband) and per-archetype clothing seams/
folds/patterns (kurta+dupatta, daura suruwal+Dhaka topi pattern
dots, school uniform pleats+tie, sari/shawl drape+border+
fringe, jacket/jeans, jersey bands, floral dress pattern dots,
police plain badge/epaulettes/pockets/belt — no insignia text,
vendor apron straps/pockets/ties, student backpack, shopkeeper
shirt+phone). Merged per anchor (5 meshes/body, 1.46–2.15k
tris), followBone-registered, matte material pass cast-wide,
only chest/hips detail casts shadows (body casts contact).
(3) closeUpCharacter pose layer profile-driven for all:
breathing rate, stoop, arm swing, bounce; greetings wave/
namaste/nod/beckon enveloped; stride matching cast-wide.
(4) people/explore seed wiring (spawn index / player seed 7),
dress() from the same variation so skin/hair/build agree with
authored detail; no RNG stream consumed. (5) traffic instanced
crowd: fragment face shading + garment folds/placket/pocket/
crease (zero tris, walker pin 114/118 intact), per-archetype
gait (child bounce, elder/police arm damp), moto helmet visor/
chin bar/stripe/vents + jacket detail and bicycle rider face
in the vehicle shader. (6) rideVehicles rider: helmet shell/
visor/strap/chin bar or hair, face, jacket zip/collar/pocket,
cuffs, gripping fingers, boot sole/toe. No invented names/
logos/text; hand pumps untouched.

Verify: typecheck clean, 1346/1346 tests (+10 realismR86
Characters; round-66 exclusivity + anchor pins in
aaaStage4Character/overhaulPhase2 updated as superseded),
build clean (dist 37,070,769 B), bench 37 calls / 266,278 tris
color (gate ≤40/300k; GLSL run color 37/265,818, mono
37/265,590, real 37/652,177 — 0 shader/page errors, only the
pre-existing PCFSoftShadowMap warning), snapshot hash 167c4fb
intact. QC: hidden_files/REALISM-R86-CHARACTERS-QC.md —
QUALITY INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61–85.

## Round 87 — Realism uplift: BUILDINGS/ENVIRONMENT/MATERIALS (2026-12-12)

User order: everything more realistic. Higgsfield is NOT
available (no connector/skill) — in-engine procedural uplift
used instead; no Runway/Krea/FLUX asset used or claimed.

Audit first: facades (windows/frames/grills/mullions/curtains/
interior depth/open+shuttered panes/doors/plinth/algae/peel/
brick/metal/glass, flat+pitched roofs, parapets, tanks, AC,
balconies, shopfronts), roads (aggregate/cracks/tar/oil/
puddles/kerb stripes/footpaths), ground (grass/scrub/fields/
soil), vegetation (crown archetypes/mango/foliage+bark
shaders), water (flow/foam/glitter/sky reflection), sky/
lighting (sun/moon/stars/IBL) were already rich — not rebuilt.
Genuine gaps closed, all shader/seeded, zero tris/calls:
(1) new envRealism.ts — seeded profiles (facadeFinish,
shopfrontProfile, treeCharacter mango/peepal/neem/sal/slim
generic character, kerbWear, skyWarmth) + patchEnvDetail
close-up shader. (2) Detail meshes stop being flat boxes:
aDetailKind instanced attribute drives shutter slats/rust/
lock bar, PLAIN signboard border/fade/sheen (never lettering),
awning stripes/scallop/dust/underside, parapet coping/joints/
streaks, balcony rail lattice + slab drip, stair-hut door/lip,
steps/pillar/stair aggregate, display-window frame/sheen,
pot rim/soil, AC fan grille/louvres, black-tank ribs/lid,
steel-tank bands, solar-panel cell grid, dish ribs, heater
lines; serialize re-apply + real-mode swap keep it.
(3) Facades both modes: open louvre shutters subset, painted
floor band subset; stylised pitched roofs get clay-tile rows
where roof colour is reddish (mirrors real). (4) Roads: kerb
stone joints/grime/paint chips; straight-edged rectangular
repair patches with tar borders (stylised + real asphalt).
(5) Ground both modes: dry mud polygon cracks, leaf-litter +
stone clusters on bare earth; walls/gates block courses +
coping (close-up surface patch). (6) Vegetation: seeded bark
character city-wide (was flat outside MAH bands), crown
character tint, dry-leaf speckle + deep underside both modes.
(7) Water both modes: floating leaf-litter flecks. (8) Sky/
lighting: skyWarmth horizon-warmth/zenith curve in lighting().
No invented buildings/businesses/names/signs; hand pumps
untouched; no RNG stream consumed (position/instance hashes).

Verify: typecheck clean, 1354/1354 tests (+8 realismR87
Environment), build clean (dist 37,132,366 B), bench 37 calls
/ 262,826 tris color (gate ≤40/300k; GLSL color 37/262,826,
mono 37/262,598, real 37/649,641 — 0 shader/page errors, only
pre-existing PCFSoftShadowMap warning), snapshot hash 167c4fb
intact. QC: hidden_files/REALISM-R87-ENVIRONMENT-QC.md —
QUALITY INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61–86.

## Round 88 — Final QA / optimization over realism rounds 85–87 + core (2026-12-12)

Full-experience QA probes (tests/realismR88FinalQa.test.ts +11):
vehicles every drive kind + ride tuktuk/bike grounded/finite and
R85 audit/variation bounded; characters all 12 archetypes finite
variation, neighbours differ; environment seeded profiles finite
at extremes; drive/ride/fly (prop+jet rotation speed, touchdown
classes)/swim/climb-state, menus/save round-trip + corrupt-save
tolerance, every weather state bounded, NPC day plans all
archetypes/hours. Higgsfield NOT available — never claimed;
in-engine procedural detail only, no external asset.
6 defect classes fixed with regression tests: (1) skyWarmth NaN/
out-of-range cloud poisoned sky colour (outputs now clamped
0..1); (2) lighting() NaN cloud/night/altitude NaN colours +
intensities (sanitized); (3) patchEnvDetail invalid/fractional/
NaN variant baked invalid GLSL (`vEnvKind = NaN.0`) and second
variant double-patch duplicated varying declarations (unknown
variant = no patch, first patch wins); (4) castVariation unknown/
null archetype crashed, non-finite seed hashed Infinity
(hoodieYouth fallback, seed normalized); (5) swim NaN depth fell
through to wade, NaN pace/pose/eye/current (finite-safe clamp +
sanitized depth/flow/phase); (6) weather rand NaN/>1 poisoned
timers + lightning flashPeak, and NaN aircraft/helicopter
touchdown classified gentle (rand draws clamped 0..1, NaN
touchdown = crash, rotor clearance finite). No geometry/draw
calls added — bench reclaim is hour-dependent density only.
Verify: typecheck clean, 1365/1365 tests (123 files, +11), build
clean (dist 37,133,548 B), bench color 37 calls / 262,020 tris
(gate ≤40/300k; mono 37/261,450, real 37/648,033 — GLSL 0
shader/page errors color/mono/real, only pre-existing
PCFSoftShadowMap warning; buildMs/mainThreadMaxMs over timing
budgets = pre-existing SwiftShader/VM artefact), snapshot hash
167c4fb intact. QC: hidden_files/REALISM-R88-FINAL-QA-QC.md —
QUALITY INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61–87.

## Round 89 — Textures/materials pipeline + capability sweep (2026-12-12)

User order: everything more realistic, try every available feature/tool,
no cartoon/plastic look. Audit: city was 100% procedural GLSL
(visualPatches/realistic/envRealism hash-noise, vertex colours,
world-space patterns, no UVs, no image textures). Genuine gap = real
surface grain/structure at close zoom. Built src/scene/texturePipeline.ts:
9 seamless tileable textures (public/textures/*.webp + manifest.json
provenance/sizes/seam ratios), RGB albedo + derived height in alpha
(shader bump + roughness variation), sampled triplanar in world space
(no UVs, zero geometry/draw calls added), modulating diffuse by ratio
to texture mean (mostly luminance, chroma 0.35 and mono-safe via uMono)
so vertex colours/mono/real-mode paint keep authored look. Integrated:
roads asphalt, sidewalks/detail-boxes/bazaar walls plaster, ground soil,
greens dirt, crowns/bushes leaf, trunks bark, compound walls brick,
clotheslines fabric, buildings plaster + rooftile (pitched reddish
roofs only) + brick (vertical reddish walls only), real-mode surfaces
mapped the same; serialize re-apply via numeric texKind/texExtra.
Defect found+fixed: numeric envDetailPatched rode the worker boundary
and made patchEnvDetail no-op after deserialize (R87 detail shader lost
in worker-built city) — guard cleared before re-apply; texPatched is
boolean for the same reason. Quality presets gain anisotropy
(2/4/8/16/8) + texDetail; ultra pixelCap/floor 2 x renderScale to 1.5
(backing cap 2.5x) is the 4K-output path — textures are 512-768px,
NOT 4K assets, recorded honestly.
Capability sweep (tried/kept/rejected in QC): built-in media generation
KEPT (asphalt/brick/rooftile/leaf 1600px, seam-fixed); Runway connected
free plan, 1 asphalt candidate generated (20 credits, 480->460) and
REJECTED (visible 2x2 repeat, less aggregate); Blender 4.5.3 LTS
installed ~/workspace/tools/blender (360MB tarball, 1.5GB disk) KEPT —
Cycles AO bake from asphalt height displacement blended into asphalt;
procedural PIL/numpy periodic-fbm KEPT (plaster/soil/dirt/fabric/bark);
image search tried, REJECTED for integration (licence unclear);
Krea/FLUX/MeltFlex/WebCAD/ElevenLabs not_connected; Mixamo no
connector (Adobe account needed); Anthropic/Higgsfield custom
connectors exist but keys test 401 invalid — NOT used, never claimed;
Meshy/Tripo/Rodin/Convai/Substance/Houdini/SpeedTree/ZBrush/
MetaHuman/Wwise/Cascadeur/Rokoko/Cloudy: no connector, unavailable.
Ground truth unchanged: no invented buildings/businesses/names/signs/
lettering, plain signs, hand pumps untouched, no snow/skyscrapers.
Verify: typecheck clean, 1373/1373 tests (124 files, +8
realismR89Textures), build clean (dist 37,133,548 -> 38,258,743 B,
+1,125,195 = textures 1,098,678 + manifest + code, ~3.0%), bench
color 36 calls / 251,220 tris (gate <=40/300k; mono 36/251,220,
real 36/638,263 — GLSL 0 shader/page errors color/mono/real, only
pre-existing PCFSoftShadowMap warning + external tunnel resource
error; timing budgets over = pre-existing SwiftShader artefact),
snapshot hash 167c4fb intact (mapCompletion green).
QC: hidden_files/REALISM-R89-TEXTURES-QC.md — QUALITY INSPECTION
complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-88.

## Round 90 — Vehicle GEOMETRY uplift (2026-12-12)

User order: every vehicle realistic, no cartoon/plastic/toy look.
R85 QC problem closed: bodies were stacked boxes under shader
detail (sedan 202 tris, bus 212, moto 108). Audit first, none
missed: traffic moto/car(sedan/pickup/SUV/microvan)/bus/truck/
bicycle/tempu, parked car variants + parked bike/scooter, station
coach/minibus/van (scaled bus geometry), drive car/SUV/pickup/
emergency/bus/truck + ride tempu/moto; helicopter + prop/jet
aircraft re-audited OK (ellipsoid/extruded forms, R63/R77), not
touched. Procedural in-code geometry (loftBody/bodyStations/
glasshouse/roofPanel/bumper/doorPlates/mirrorUnit/tubePart/
fenderArc in traffic.ts): chamfered cross-section swept through
profile stations with smooth normals — dropped/tapered nose,
tucked tail, rolled shoulders, tumblehome glasshouse with raked
screens, rolled roof, real wheel-arch openings over both axles
(dark underbody = wheel well), dished wheels (sidewall step +
recessed rim face, circle-scaled shoulder), mirror housings with
glass, swept lamp housings, door plates + handles, A/B pillars,
tube bicycle frame, lofted moto tank/seat + round helmet, lofted
tempu cowl/canopy. Drive vehicles: lofted body/hood/trunk/roof/
bumpers, lathe-profile tyres + dished rims + brake discs, matte
paint (roughness .44/clearcoat .32, was glossy plastic); ride
tuktuk lofted body/cowl/canopy, lathe tyres, matte paint.
Dimensions/glass bands/door apertures unchanged, so R85 shader
detail + seeded variation land as before; plain plates, no
invented liveries/lettering, no tractor/sports car.
LOD/instancing: bench probe showed moto 550 + tempu 174 packed
instances dominate; moto/tempu split near (lofted, <=50 m) / far
(pooled pre-R90 geometry) = +3 draw calls; cars/bus/truck/bicycle
detailed at all ranges; parked lean loft (arch tyre discs) in
detail-LOD chunks. Tools: procedural TypeScript only — Blender
4.5.3 available but glTF cannot carry the merged tint/limb/pivot
attribute set without a loader rewrite, recorded honestly;
Runway/media generation not used (no texture gap this round);
Higgsfield/Anthropic keys invalid, Krea/FLUX/MeltFlex/WebCAD/
ElevenLabs not connected, Mixamo no connector — none claimed.
Verify: typecheck clean, 1381/1381 tests (125 files, +8
realismR90Vehicles; tri pins + unculled totals re-baselined
443,937 -> 650,591 colour / 711,779 -> 918,433 real, detail-LOD
culled at bench framing), build clean (dist 38,258,743 ->
38,296,126 B, +37,383), bench color 39 calls / 294,816 tris
(gate <=40/300k; mono 39/294,816, real 39/681,859 — GLSL 0
shader/page errors color/mono/real, only pre-existing
PCFSoftShadowMap warning; timing budgets over = pre-existing
SwiftShader artefact), snapshot hash 167c4fb intact.
QC: hidden_files/REALISM-R90-VEHICLES-QC.md — QUALITY INSPECTION
complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-89.

## Round 91 — Characters + vegetation realism (2026-12-13)
Audit: R86 cast detail + R87 tree character existed; gaps were
segment-less fingers, flat skin/hair, no R89 fabric on the cast
(world-triplanar would swim), stiff gait shoulders, banana/bamboo
absent, species crown proportions unwired, flat-shaded blob crowns,
diamond shrubs/blob tufts, real crown 180 tris/tree unculled.
Built: segmented curled fingers (per-finger length), eyelash/temple/
jaw face form, icosahedron detail parts (36->20 tris), skin pore/tone
+ hair strands + R89 fabric triplanar in bind object space, matte
floors, gait chest counter-yaw/head bob/carry angle/idle elbow bend,
rider jacket fold/grain shader; banana/bamboo garden profiles on the
existing instanced trunk/crown meshes (green-stem culm rings/sheaths
in bark shader), species crownW/H wired, drooping-skirt flattened-top
smooth crowns with leafy rim discard, asymmetric shrubs, grass-blade
tufts, real-mode crown cluster self-shadow. Headroom reclaimed:
stylised crown 23->19, real crown 180->111, lane tufts 8->5 tris.
Tools: procedural TS/GLSL + integrated R89 textures only; Blender
glTF cannot carry merged instanced attrs / bind-space accessories,
Runway/media not used, Higgsfield/Anthropic keys invalid,
Krea/FLUX/MeltFlex/WebCAD/ElevenLabs/Mixamo unavailable — none claimed.
Verify: typecheck clean, 1390/1390 tests (126 files, +9
realismR91CharactersVegetation; crown/real-crown/unculled-total pins
re-baselined 650,591->642,381 colour / 918,433->799,333 real), build
clean (dist 38,296,126 -> 38,314,605 B, +18,479), bench color 39
calls / 284,948 tris (gate <=40/300k, 9,868 reclaimed; mono
39/284,948, real 39/511,636; GLSL 0 color/mono/real, only
pre-existing PCFSoftShadowMap warning), snapshot 167c4fb intact.
QC: hidden_files/REALISM-R91-CHARACTERS-VEGETATION-QC.md — QUALITY
INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-90.

## Round 92 — Lighting/post/water/sky + final QA (2026-12-13)
Audit-first: exposure was pinned 1.08, final pass a constant 0.30
vignette, bloom threshold stepped at night=0.5, shadow normalBias
constant 0.6 m (contact shadows detached in near mode), fog far
750 m at street / extent*8 in map, sun disc + stars ignored cloud,
water reflected hardcoded day-blue (wrong at dusk/overcast/mono)
with metalness 0.1, night hemisphere 1.15 washed out lamp pools,
sodium pools full-saturation orange, litShare(NaN)=NaN.
Built: src/scene/lightingGrade.ts pure grade — exposureFor
(day 1.05/overcast +0.07/dusk lift/night 0.94), gradeFor final
pass (desat 0.92->0.85 night, mono spared, contrast/lift,
vignette 0.20->0.10), smooth bloomFor, shadowBiasFor texel-scaled
(near 0.16 m), fogRangeFor (street 420->1600, map extent*1.1->3.2,
night/weather pull-in), sunDiscAmount/starAmount cloud-damped,
backingCapFor ultra 3x (1280 CSS x renderScale 1.5 = 3840 backing,
honest 4K-output path). Sky palette desaturated, night hemi
1.15->0.62 (day 1.57 unchanged), clouds take sun colour, water
reflects live uSkyHorizon/uSkyZenith + rain dimples, metalness 0,
lamp pools muted/tighter/asphalt grain, sky dome 16x10->12x8
(288->168 tris reclaim). Interiors/facade depth re-audited
(interior mapping R-completion) — no cheap genuine gap, untouched.
No ray tracing/Lumen claim. Tools: procedural TS/GLSL only;
Blender not integrated for shader/post work, Runway/media not
used, Higgsfield/Anthropic keys invalid, Krea/FLUX/MeltFlex/
WebCAD/ElevenLabs/Mixamo unavailable — none claimed.
Verify: typecheck clean, 1401/1401 tests (127 files, +11
realismR92LightingQa incl. 24h x cloud full-experience probe;
hemi/fog/sky-segment pins re-baselined), build clean (dist
38,314,605 -> 38,319,154 B, +4,549), bench color 39/284,828
(gate <=40/300k; mono 39/284,828, real 39/511,636; GLSL 0
color/mono/real, only pre-existing PCFSoftShadowMap warning),
snapshot 167c4fb intact.
QC: hidden_files/REALISM-R92-LIGHTING-QA-QC.md — QUALITY
INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-91.

## Round 93 — Close-up people life (2026-12-13)
Audit: R86/R91 gave face/hands/hair/clothing form + materials,
but faces were frozen (R91 limit: no blink/lip motion), idle
gaze was one shared sine, gait mirror-symmetric with rigid
pelvis/wrists and a sine-only ankle, thumb was mound+nail
beside segmented fingers, no nostril wings, resting hand curl
and hair volume identical for neighbours, cloth folds shared
one phase, skin had no sheen variation/translucency, instanced
walkers never blinked.
Built: castRealism lifeVariation (seeded blink/gaze/asymmetry/
shift/talk/hand-curl/hair-volume/fold-phase per person);
closeUpCharacter blinkAmount/gazeAt stepped holds/mouthAmount
phrase-gated, pose gains hipsYaw/hipsRoll/wrist lag+roll,
gait asymmetry, toe-off ankle lobe, greeting wrist press/flick;
humanModel eyelid shells + nostril wings + segmented thumb
(+~104 tris/body, cast scene only), patchFaceLife vertex masks
(blink/mouth/brow, 1 uniform/body, 0 draw calls), skin sheen
variation + warm fresnel translucency rim, fabric drape factor
+ wrinkle frequency + per-person fold phase; traffic walkers
blink in cloth shader by instance hash (uTime). Player shares
the archetype body path (seed 7). Matte floors kept.
Tools: procedural TS/GLSL only; Blender glTF cannot carry
merged tint/limb/pivot attrs, Higgsfield/Anthropic keys
invalid, ElevenLabs not connected, Mixamo no connector —
none claimed. No spending.
Verify: typecheck clean, 1411/1411 tests (128 files, +10
realismR93People, no re-pins), build clean (dist 38,319,154
-> 38,327,867 B, +8,713). Bench: 38 calls; tris are
clock-driven traffic density (slider UTC+7): 277,854 at
09:00, 306,912 at 11:00, 310,128 at 12:52 (mono 310,014,
real 536,708) — R92 39/284,828 was a morning-clock run;
R93 adds 0 tris to the demo bench scene (cast excluded
there, traffic change shader-only), so midday >300k is
pre-existing density, not this round. GLSL 0 shader/page
errors color/mono/real. Snapshot 167c4fb intact.
QC: hidden_files/REALISM-R93-PEOPLE-QC.md — QUALITY
INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-92.

## Round 94 — Buildings/streets close-up + headroom reclaim (2026-12-13)
Audit: R87/R89/R92 left detail kinds utility/downpipe/threshold/
light/antenna with NO shader branch (flat boxes); display windows
had no depth behind glass, signs no mounting, awnings no sag,
shutters no hasp, parapets no coping joints, hut doors no
hardware; facade door had no handles/hinges/transom, every pane
mirrored identically, interiors had no side walls; roads had no
trench/manhole/grate, kerbs no tyre scuff. Bench audit (midday):
traffic ~202k of 308k tris, cars drew 518-578-tri models at every
range (~34k), moto-far 55k, tempu-far 41k, walkers 25k, crowns 39k.
Built (shader-first, seeded, plain signs, no invented goods/text):
envRealism streetfrontProfile + branches for the five missing
kinds, display shelving depth/mullions/streak, sign straps/drips,
awning sag/seams/valance, shutter hasp/handle/seal, parapet
coping joints/drip groove/moss, hut hardware/vent, slab fascia,
step nosing, local-base contact grounding; buildings.ts door
hardware/reveal/kick/transom, per-pane glass streak+dust,
interior side walls/second block/doorway, sill drip groove, vent
jali, roof drain, tin screw rows (realistic.ts mirrors door/
glass/interior); roads.ts utility trench, manhole rings, drain
grates, kerb scuff/chamfer/joint moss.
Reclaim: pooled car far LOD beyond 60 m (210-tri average-envelope
loft, per-variant carFarScale, +1 mesh), moto/tempu far wheel
caps 6->4 segments (shader circle-clip), tempu passenger
trousers as fins (moto far 108->100, tempu 222->202). Sim midday
traffic 201,668 -> 174,974 tris.
Tools: procedural TS/GLSL only; Blender not integrated (shader/
LOD work, glTF attr limits), Higgsfield/Anthropic keys invalid,
ElevenLabs not connected, Mixamo no connector — none claimed.
Verify: typecheck clean, 1422/1422 tests (129 files, +11
realismR94BuildingsStreets; re-pins: R90 LOD car/far-tris,
detailRound4 body map +car:0:far), build clean (dist
38,327,867 -> 38,383,437 B), bench same-session color
38/307,832 at 12:57 slider -> 38/279,900 at 13:06 slider
(-27,932, gate <=40/300k met at midday; mono 38/279,204, real
38/505,210; GLSL 0 shader/page errors color/mono/real, only
pre-existing PCFSoftShadowMap warning), snapshot 167c4fb intact.
QC: hidden_files/REALISM-R94-BUILDINGS-STREETS-QC.md — QUALITY
INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-93.

## Round 95 — Nature/water/sky/weather realism (2026-12-13)
Audit (R87/R91/R92 QC + code): vegetation/water/sky/weather already
rich, not rebuilt. Genuine gaps: real-mode water still reflected
hardcoded day-blue (R92 fixed stylised only) and ignored rain on
the surface; still ponds had leaf flecks but no algae/duckweed;
river had foam/depth bands but no sediment banks, current streaks
or edge foam line; moon was a full disc dimmed by phase (no
crescent); sun was a pow() blob; fog washed pale at dawn/dusk
while the sky burned warm and zenith went dark orange overhead;
all 48 cloud puffs shared one radial-gradient disc; rain was
round points; foliage/bark/grass ignored wetness while roads
wetted (inconsistent), dry patches stayed straw in rain; crowns
had no interior pockets (stylised) or branch hints; trunks met
the ground with no root flare; no rain splash on ground.
Built (shader-first, seeded, zero new tris/calls, Terai no-snow):
natureRealism.ts pure skyGradient (fog===horizon all hours,
midday-only haze pull, blue-grey twilight zenith, overcast
flattening), moonDiscLit terminator + shared MOON_DISC_GLSL
(crescent/gibbous, earthshine, maria) both skies, seeded
cloudLobes/cloudTint, rain streak-sprite shaders. CityScene:
limb-darkened sun disc + horizon aureole, multi-lobe cloud
texture + per-puff instance tint, streak rain with wind slant +
light-following tint. visualPatches + realistic mirrors:
still-water algae/duckweed, sediment banks, downstream current
streaks, edge foam line, real live-sky water + rain dimples,
crown interior pockets + underside branch hints, buttress root
flare (vertex, both modes), wet foliage/bark/grass deepening +
dry-patch re-greening, ground/plaza/soil splash rings.
Tools: procedural TS/GLSL only; Blender not integrated (shader
work), Higgsfield/Anthropic keys invalid, ElevenLabs not
connected, Mixamo no connector — none claimed, no spending.
Verify: typecheck clean, 1440/1440 tests (130 files, +18
realismR95Nature; re-pins: ground uniform list +uTime/uWet in
vegetationRound1/detailRound3), build clean (dist
38,383,437 -> 38,409,516 B), bench same-session color
38/275,198 at 13:16 slider -> 38/271,066 at 13:25 slider
(zero geometry added, delta is clock density; mono 38/270,606,
real 38/496,950; GLSL 0 shader/page errors color/mono/real,
only pre-existing PCFSoftShadowMap warning; one duplicate
uSkyTop decl caught by GLSL check and fixed), snapshot 167c4fb
intact, 721 trees untouched.
QC: hidden_files/REALISM-R95-NATURE-QC.md — QUALITY INSPECTION
complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-94.

## Round 96 — Vehicles/aircraft/helicopter close-up + sound + final QA (2026-12-13)
Audit (R85/R90/R93/R94/R95 QC + code): lofted bodies, shader detail,
seeded variation, far LODs already rich, not rebuilt. Genuine gaps:
vehicle glass/paint mirrored hardcoded day-blue at midnight/dusk
and vehicles stayed dry while roads/foliage wetted (R95); lamp
lenses were flat washes, tread had chevrons but no circumferential
main grooves/shoulder blocks, lower-body dust only darkened
(invisible on dark paint), panel gaps had no highlight wall,
exhaust no heat tint; helicopter glazing flat vertex colour, no
door seams, uniform blur disc with hard rim; aircraft glossy
clearcoat paint + metallic glass, uniform prop-blur disc, orange-
plastic exhaust glow; drive/ride glazing pale plastic blue. Sound:
fixed synth patches (engine/tyre/rain/wind filters never tracked
state), lone-saw engine, single-tone horn, identical footsteps,
and a DEFECT — rotor chop LFO depth fixed 0.5 on the gain param,
so chopped rotor noise sounded with no helicopter present.
Final-QA probes over R93-R95 found NaN defects: closeUpPose
hostile time/speed/phase poisoned bone rotations, mouthAmount
NaN talking, greetingEnvelope NaN duration, strideTimeScale NaN
nominal, spatialGain NaN ref/max, NaN rpm idled the engine layer.
Built (shader-first, seeded, zero new tris/calls): traffic vehicle
detail on live-sky uniforms (glass env + paint sheen follow dusk/
overcast/night/mono) + wet response (paint darkens, dust washes,
glass runnels/speckle, wet tyre), fluted lamp lenses + housing
gasket + facets, tail-lens ribs, three circumferential tread
grooves + shoulder blocks + tread dust + sidewall ring shading,
pale-tan Terai dust, panel-gap highlight walls, exhaust heat
tint. Helicopter: glazing fresnel to live sky, door shut-lines,
exhaust soot, belly grime, radial rotor-blur density. Aircraft:
matte paint, dielectric glass, feathered prop blur, additive
exhaust. Drive/ride darker dielectric glazing. Sound: pure
bounded filter/rate tracking (engine/tyre/rotor/rain/wind),
engine sub-octave, dual-tone horn, footstep jitter, rotor chop
depth scaled to layer gain (defect fix); levels conservative,
ambient defaults untouched, not listen-checked. All NaN defects
fixed with regression tests.
Tools: procedural TS/GLSL only; Blender not integrated (shader/
material work), Higgsfield/Anthropic keys invalid, ElevenLabs
not connected (no voice claims), Mixamo no connector — none
claimed, no spending.
Verify: typecheck clean, 1454/1454 tests (131 files, +14
realismR96FinalQa; re-pins: vehicleRound1/vehicleRound2 sky-env
token, realismR86Characters cache key), build clean (dist
38,409,516 -> 38,428,914 B), bench color 38/267,162 at 13:37
slider (zero geometry added; mono 38/266,816 at 13:38, real
38/493,624 at 13:39; gate 40/300k met; GLSL 0 shader/page errors
color/mono/real, only pre-existing PCFSoftShadowMap warning),
snapshot 167c4fb intact, 721 trees untouched, MAH files untouched.
QC: hidden_files/REALISM-R96-FINAL-QA-QC.md — QUALITY INSPECTION
complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-95.

## Round 97 — Enterable interiors realism (2026-12-13)
Audit (all 10 master-prompt aspects, R85-R96 QC + code, weakest
first): 1 buildings — exteriors done R87/R94 but enterable
interiors untouched since Phase 4 (interiors.ts zero
onBeforeCompile, one flat vertex-colour material roughness 0.92
for plaster/fabric/fridge/skin alike, door inset panels in the
exact door colour = invisible, flat HSL TV, static clock hand,
occupant heads featureless boxes); 2 sound (synth only, no
voices/recordings, never listen-checked, R96 tracking); 3 people
(close-up faces/hands stylized, no teeth/phonemes, R93 life);
4 performance (evening peak + real mode over 300k tris, presets
exist); 5 animation/life (rich NPC routines; occupants do not
walk rooms, browse slides); 6 materials/textures (R89 nine
512-768px textures, interiors excluded until now); 7 vehicles
(R85/R90/R96, opaque glass, low-poly extreme close-up); 8
roads/streets (R87/R94 shader form, no displacement); 9 nature
(R91/R95, flat cloud puffs, two-colour water); 10 sky/light/
weather (R92/R95 fog=horizon, moon crescent; no volumetric/RT).
Built Round 97 = buildings/interiors, shader-first, seeded, zero
new draw calls (interior-only occupant face/clock boxes): new
interiorRealism.ts (interiorProfile/interiorHash seeded bounds,
classifyInteriorKind palette-first, interiorRoughness,
clockHands, tvPicture, applyInteriorDetail, createTvScreen).
BoxBatch writes aIntLocal/aIntHalf/aIntKind/aIntSeed per vertex;
one shared patch shades plaster mottle/trowel/grime, floor tile
grout + per-tile tint + speckle, wood grain + plank seams,
fabric weave/folds, curtain folds/hem, ceramic glaze, brushed
metal (+metalness), plain goods label bands (no lettering),
skin/hair/leaf/paper-border/glass streak, edge contact AO +
floor grounding, per-kind roughness. Explicit kinds at walls/
floor/ceiling/curtains/glass/door/furniture goods/occupants;
door insets darkened so panels read; occupant eyes/brows/nose/
lips/ears/thumb; TV scanlines/rolling bar/static/vignette +
off-glass streak; wall clock hour/minute hands follow game hour
+ sweeping second hand. Mono patch composes (verified render).
Tools: procedural TS/GLSL only; Blender not integrated (shader
work, glTF attr limits), Higgsfield/Anthropic keys invalid,
ElevenLabs not connected, Mixamo no connector — none claimed,
no spending.
Verify: typecheck clean, 1467/1467 tests (132 files, +13
realismR97Interiors, no re-pins), build clean (dist
38,428,914 -> 38,444,908 B), bench color 38/253,264 at 14:31
slider (gate 40/300k met; mono 38/253,264 at 14:32, real
38/479,958 at 14:33, real-mode tri cost pre-existing; timing
over budget = pre-existing SwiftShader artefact), GLSL 0
shader/page errors color/mono/real + interior shader compile/
render probe 19 calls/6,060 tris house+door, snapshot 167c4fb
intact, 721 trees untouched, MAH files untouched, hand pumps
untouched.
QC: hidden_files/REALISM-R97-INTERIORS-QC.md — QUALITY
INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-96.

## Round 98 — Sound realism (2026-12-13)
Audit-first (worldAudio.ts + ambientAudio.ts + R81/R96 QC, weakest
aspect #2 of the R97 ranking): no limiter/compressor in either
audio context and the worst-case layer sum exceeds 1.0 before the
master (clipping possible at full volume); traffic completely
silent (only the player's own horn sounded, fixed 2 m, no pan ever
passed by any caller, no Doppler — R81 recorded limit); no
distance air absorption (far cues only quieter, same brightness);
mono 2 s noise loop, ambient's four layers phase-locked to ONE
source; nature rustle identical day/night and the 'bird'/'door'
one-shot kinds had no caller anywhere ('dog' still uncalled — no
dogs modelled, not invented); indoor footsteps sounded as asphalt;
dual-tone horn summed to 1.55x its documented peak; NaN pan
reached the AudioParam; dayFactor fed to worldAudio but unused.
Built: master DynamicsCompressor limiter in both contexts
(-12 dB threshold, ratio 12, transparent below threshold — no
loudness change; offline-render probe: 1.35-amplitude signal peaks
0.923 after the limiter); spatial traffic pass-by layer (saw
fundamental by kind + band-passed noise through air-absorption
lowpass + stereo pan + Doppler detune, peak 0.10, fed at the
existing ~8 Hz audio tick from traffic.nearestAudibleVehicle —
read-only scan, only while sound runs, 3D distance so aerial
views stay quiet); airAbsorptionHz on every one-shot (transparent
<=4 m, ~3.2 kHz at 60 m) + dopplerRate/sanitizePan pure helpers;
stereo decorrelated 4 s noise with per-layer source/loop offsets
(same white spectrum, layer gains exactly unchanged); wildlife
scheduler in ambientAudio (day birds with dawn/dusk shoulder,
night crickets, silenced by rain/altitude, seeded chirp variation,
peak <=0.032; rain01 fed from weather); engine idle putter AM
(depth rides layer gain); door thunk wired on vehicle seat/exit;
indoor step-wood footstep; horn peak normalised to documented
0.22. Ambient defaults untouched (gainsForEnvironment pinned
exact); synth only, NOT listen-checked, no recordings/voices.
Tools: procedural TS only; ElevenLabs not connected (user step:
connect the ElevenLabs account via the connector link, then NPC
voices can be generated — none claimed), Higgsfield/Anthropic
keys invalid, Mixamo no connector, Blender not integrated (audio
work) — none claimed, no spending.
Verify: typecheck clean, 1484/1484 tests (133 files, +17
realismR98Sound; re-pins: realismRound7 fake gains playbackRate +
source count 1->4 per-layer decorrelation), build clean, bench
color 38/251,892 @14:45 slider (mono 38/251,892 @14:46, real
38/478,700 @14:47) within 40/300k gate, GLSL 0 errors
color/mono/real, dist 38,444,908 -> 38,452,624 B, snapshot
167c4fb intact, 721 trees untouched, MAH files untouched, hand
pumps untouched.
QC: hidden_files/REALISM-R98-SOUND-QC.md — QUALITY INSPECTION
complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-97.

## Round 99 — People close-up + animation/life (2026-12-13)
Audit-first (castRealism/closeUpCharacter/humanModel/nepaliCast/
people/npcLife/cityLife/interiors occupants + R86/R91/R93 QC,
people aspect #3 of the R97 ranking): talk mouth had no teeth/
cavity/tongue behind the dropping lower lip; ears two smooth
ellipsoids (no helix/tragus/lobe), palms smooth mounds, hair a
solid matte cap; rig eyes floored at roughness 0.7 with brows
(no wetness/catchlight), lips dry at 0.9; posture identical per
archetype (stoop only), age binary (adults never grey), cloth
uniformly new with rigid hanging drape; every group/seated
member talked+gestured simultaneously forever, gaze wandering
away from the partner; feet flat on slopes (single foot height,
no ankle adaptation); setSeated snapped in one frame; carry arm
static, bag hand swinging free; phone head frozen; idle sway
only; interior occupants sine-slid with gliding feet, breathing
bob floated the whole figure, eyes never blinked; instanced
walkers flat eye dots + dark mouth line.
Built seeded, shader-first/merged geometry (cast excluded from
bench scene, bench tris unchanged by construction): lifeVariation
posture (stoop jitter/head tilt/shoulder drop), age greyMix +
greyBlendHex (adults gradual, elders mostly, youth/child never)
+ bounceScale, fidget seed, cloth sun-fade; mouth cavity/teeth/
tongue, ear helix/tragus/lobe, palm creases, hair flyaways;
eye-wetness patch (0.14 roughness, catchlight; brows matte),
lip sheen, hair sheen, fabric fade patches, cloth-sway vertex
shader on chest/hips drape (zero tris/calls); talkTurn
conversation turn-taking (pair complements, one speaks) +
listen gesture (nods, mouth closed) + head tracking to partner;
idle fidgets; slopePitchFor feed (ankle/chest/head + partial
body pitch); eased sit/stand seatBlendStep; carry load sway,
phone thumb-scroll; occupant eyelid blink, browse dwell-walk-
dwell step bob, breathing on head not feet; walker catchlight
+ lip tint.
Tools: procedural TS/GLSL only; Mixamo no connector (user:
Adobe sign-in at mixamo.com, download FBX animations, hand
files over for retargeting), ElevenLabs not connected (user:
connect account via connector link), Higgsfield/Anthropic keys
invalid, Blender not integrated (glTF attr limits) — none
claimed, no spending.
Verify: typecheck clean, 1500/1500 tests (134 files, +16
realismR99People, no re-pins), build clean, bench color
38/251,774 @14:55 slider (mono 38/251,774 @14:56, real
38/478,582 @14:57) within 40/300k gate, GLSL 0 errors
color/mono/real + 12-archetype accessory render probe 53
calls/21,048 tris color and mono 0 errors, dist 38,452,624 ->
38,463,957 B, snapshot 167c4fb intact, 721 trees untouched,
MAH files untouched, hand pumps untouched.
QC: hidden_files/REALISM-R99-PEOPLE-QC.md — QUALITY
INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-98.

## Round 100 — Performance/quality reclaim + final QA (2026-12-13)

FINAL round of the master-prompt pass (performance aspect, #4
weakest-first after R97 interiors, R98 sound, R99 people).
Audit-first tri composition (node sim, demo city + Traffic map
mode): midday traffic 186,276 tris, evening peak 456,676,
morning 373,884; truck 60x554 + bicycle 119x272 + bus 17x528 at
peak drew detailed models at EVERY range (last kinds without
far LOD); LOD distance was ground distance to the view centre
in map mode, so near models drew at 880 m bench height;
walkers 372x~115 at peak with no far LOD; real-mode crowns
111 vs 19 tris x 1,982 trees = ~182k of the real bench excess.
Built reclaim, no visible quality loss, nothing removed:
bus/truck far LOD beyond 70 m (220/200 tris), bicycle beyond
50 m (114 tris, pedal limbs kept), true camera-distance LOD
for vehicles + walkers, walker far geometry 66/70 tris beyond
60 m (limb tags + big-silhouette cast fins kept), real-mode
crown distance LOD (111-tri crown within 150 m, 19-tri
same-material beyond, hysteresis, restore teardown). Sim
traffic: midday 186,276 -> 146,482, peak 456,676 -> 354,888,
morning 373,884 -> 296,168.
Final QA hostile-input sweeps (NaN/Infinity/negative/extreme)
over R97 interior, R98 audio, R99 people helpers + weather/
swim/NPC/save spot systems: 3 defect classes found + fixed
with regressions — unbounded engine-putter/rotor-chop
modulation depths, blink stuck shut on hostile life,
NaN/Infinity pose from hostile life fields. All-10-aspect
verdict table in QC.
Tools: procedural TS only; Higgsfield/Anthropic keys invalid,
ElevenLabs not connected (user: connect account via connector
link), Mixamo no connector (user: Adobe sign-in at mixamo.com,
download FBX animations, hand files over for retargeting),
Blender not integrated (glTF attr limits) — none claimed, no
spending.
Verify: typecheck clean, 1510/1510 tests (135 files, +10
realismR100PerformanceQa; re-pins realismR90Vehicles,
realismR94BuildingsStreets, detailRound4, animationRound1 —
all LOD-split consequences, explained), build clean, bench
color 38/251,774 @15:00 slider -> 32/222,734 @15:12 (mono
32/222,734 @15:13, real 38/478,582 -> 32/222,644 @15:14;
real mode now inside 40/300k gate), GLSL 0 errors
color/mono/real, dist 38,463,957 -> 38,470,967 B, snapshot
167c4fb intact, hand pumps untouched, MAH files untouched.
QC: hidden_files/REALISM-R100-PERFORMANCE-QA-QC.md — QUALITY
INSPECTION complete. FULLY COMPLETED not claimed.
Agent clone, NOT pushed — queued after rounds 61-99.

## Round 101 — GTA-feel aircraft crash/blast (2026-12-14)
Audit: vehicle explosion existed (Phase 6), aircraft crashes had no blast.
Built crashBlast.ts severity tiers (speed/descent/surface/airframe), scaled
fireball/debris/shockwave/scorch/flash in pooled DamageFx (zero new draw
calls), burning-wreck fire->smoke->burnt timeline, rotor-strike sparks +
rotor break, water splash/steam (no underwater fireball), camera shake,
NPC flee + alarm, distance-delayed synth boom. People never harmed, player
wakes unhurt, hand pumps/heritage protected, ground truth unchanged.
+9 tests, 1532/1532. QC: hidden_files/REALISM-R101-CRASH-QC.md.

## Round 102 — Real ride feel: helicopter/jet/prop/car kinds/bike/tempu/bus/truck/bicycle (2026-12-14)
Audit first: physics cores already strong (heli spool/ground-effect/
translational-lift/VRS/autorotation/wind/turbulence; aircraft spool/
stall/flap/gear drag; per-kind drive profiles + surface/wet grip;
gearbox shift dip; suspension; exhaust; layered audio) — not rebuilt.
Missing was the feel layer: first-order damp everywhere, no overshoot/
pendulum/wheelspin/drift/ABS/buffet/speed-FOV/shake coupling.
Built rideFeel.ts pure finite-safe helpers + wiring: second-order
spring lag/inertia; per-kind feel table for car/SUV/pickup/emergency/
moto/tempu/bus/truck + existing coach/minibus/van/microvan/bicycle
variants (drive lag, steering rate/weight, body spring, bounce, shift
jerk, spin/drift tendency, brake dive, vibration, FOV speed); torque
curve, shift jerk, wheelspin, drift/counter-steer recovery, handbrake
slide, ABS judder, tyre screech vs wet spray/dust/smoke, pothole/road
bumps, damage pull/vibration, weather grip. Helicopter: collective/
cyclic lag, pendulum swing, torque yaw, wash, spool shake, cockpit
vibration by RPM/load/VRS/ETL, rotor-load sound pitch/chop. Jet/prop:
spool lag (idle bite), accel push, runway bumps, lift float, stall
buffet, G camera, control heaviness, flap/gear drag noise, firm-
landing bounce + tyre smoke, brake judder/reverse roar. Moto: lean
spring + counter-steer flick, controlled wheelie, rear slide, brake
dive, rider shift, vibration; bicycle pedal effort/cadence/coast/
bell/wobble helpers (bicycle is existing traffic kind, no new mode).
Camera: speed FOV widening + deterministic road/engine/wind/buffet/
damage shake all vehicles. Sound: engine load/wheelspin growl, slip
screech feed, rotor load, buffet/drag cabin rumble. Zero new draw
calls/tris (pure TS, no shader change). People never harmed, hand
pumps protected, ground truth unchanged, controls/bindings unchanged.
No external tool used/claimed (Higgsfield/Anthropic keys invalid,
ElevenLabs not connected, Mixamo no connector).
Verify: typecheck clean, 1565/1565 tests (+33 rideFeel: lag/spring,
per-kind params, stall/shift/drift/lean/wheelie/bicycle, hostile-input
sweep, physics integration), build clean, bench color 39/244,469
inside 40/300k gate (mono/real in QC), GLSL 0 (no shader change,
bench no page errors), snapshot 167c4fb intact.
QC: hidden_files/REALISM-R102-RIDE-FEEL-QC.md.

## Round 103 — every vehicle realistic close-up (2026-12-14)
Audit vs R85/R90/R96/R102: traffic/parked/station shader finish already
deep; detailed drive/ride/heli/prop/jet materials were flat colours.
Built vehicleFinish.ts shader finish (flake/orange-peel/dust/mud/
scratches/glass streaks/rubber dust/brushed metal/fabric weave + wet
darkening/roughness via shared uWet), seeded per kind, zero new
calls/tris. 1572/1572 tests (+7), GLSL probe 13 models 0 errors,
bench night 41/255,421 (zero new calls; R102 day 39/244,469),
snapshot 167c4fb intact. QC: hidden_files/REALISM-R103-VEHICLES-QC.md.

## Round 104 — vehicles feel + look most realistic (2026-12-14)
User verdict: R103 shader finish not enough. Audit: traffic/parked/station
Lambert (no specular/env), detailed paint matte/dull, pale glass, no contact
shadow under player vehicle (floats), slab wheel spokes hiding rims, flat box
lamps, faceted Lambert helicopter, doors/trunk snap, no body weight transfer
in model, static wipers, tuk-tuk GLB clone no finish. Built vehicleRealism.ts
(dielectric clearcoat paint, dark glazing, chrome/rubber params, radial
contact shadow, body heave/roll/pitch from suspension corners, tyre squash,
eased hinges, idle shake, wiper sweep); traffic/parked/station Standard
paint; drive geometry (slim spokes/lugs/caliper/rim lip, lamp lens+reflector
bowls, splitter/diffuser/arch trim/hood shut/shark-fin/seat bolsters);
ride clearcoat + contact shadow + bike details + tuk finish; helicopter
Standard satin + smooth shell + airframe detail; aircraft airframe params.
QC: hidden_files/REALISM-R104-VEHICLE-REALISM-QC.md.

## Round 105 — Nepali traffic behaviour/physics (2026-12-14)
Expanded spec audit: left-side driving, mixed traffic, congestion speedRatio,
junction yield/crossing stop, kerb parking + reverse-in, moto filtering,
per-kind accel/brake/turn (bus/truck slow), wheel phase = dist/radius,
steering bicycle-model, bank/pitch/bounce, narrow-road slow, no-overlap
clamp already existed. Gap: cars never overtook. Built overtakeOffset
(car/tempu, wide roads, much slower leader, right side, indicator, lateral
clamp guarded). No tractor (not in code/evidence), no invented signals.
QC: hidden_files/REALISM-R105-TRAFFIC-QC.md.

Round 106 (2026-12-16): vehicles look more real — horizon reflection
band/shoulder/sky on traffic paint, horizon+curvature+orange-peel on
detailed finish, arch depth gradient, sharper clearcoat, rain visors,
mirror indicators, bumper rubbing strips, door edge guards, sill
scuffs. QC: hidden_files/REALISM-R106-VEHICLES-QC.md.

Round 113 (2026-12-18): vehicles + buildings/streets deep detail
(round 2 of 3 sequential R112-114). Shader-only age/wear/interior/
furniture cues: seatbelt/visors/parcel shelf, bleach/beading/chips,
mudflaps, plain bus route board, truck tarpaulin, tempu canopy
stitch, lamp ageing, reflective tape, tyre/rim wear; mosquito-mesh
panes, meter/conduit, repaint patches, terrace tiles, tin seams;
ghost lane line, kerb litter, cement spill; AC/tank/solar wear.
QC: hidden_files/REALISM-R113-VEHICLES-BUILDINGS-QC.md.

Round 114 (2026-12-18): environment + systems deep detail
(round 3 of 3 sequential R112-114). Audit: sun disc/aureole,
cloud shadows, water foam/glitter, splash rings, mud cracks,
bird/cricket, horn/indicator, adaptive ratio, damped camera
already existed. Built missing only, shader/pure-logic zero
tris/calls: antisolar rainbow (primary+secondary, wet+low sun+
broken cloud; colour/mono dome + real sky), Terai heat-haze
horizon shimmer, patchy drifting ground mist (dawn/dusk wet +
fog state), dusk fireflies over greens, night film grain in
grade pass, frog chorus near water (rain-tolerant), adaptive-
quality hysteresis (sustained evidence + cooldown, no yo-yo
resize). QC: hidden_files/REALISM-R114-ENVIRONMENT-SYSTEMS-QC.md.

Round 115 (2026-12-18): weakest-area deep detail — faces,
vegetation, ground light, tyres. Audit: teeth/lips/eyes-wet,
crown cluster/frond/fruit, ground mist/fireflies, tyre scuff
already existed. Built missing only, shader/pure-logic zero
tris/calls: face micro-detail (nostril openings, philtrum,
chin crease, nasolabial fold), eye lower-waterline glint,
leaf-vein streaks + wet backlit dew glint, canopy sun-fleck
dapple drifting over green ground in direct sun, tyre
sidewall moulding rings (no lettering) + contact dust ring.
QC: hidden_files/REALISM-R115-WEAKEST-AREAS-QC.md.

Round 116 (2026-12-18): deeper realistic feel — eye adaptation
(exposure eases to target, dark slower than bright; no slider
flash-cut), landing camera dip (knees absorb jump impact,
reduced-motion honoured), cloud-softened shadows (PCF radius
grows with overcast/low sun, hard at clear noon). Audit:
gusts, doppler/pass-by audio, speed FOV, brake dive, NPC
notice already existed. Pure-logic + wiring, zero new
tris/calls. QC: hidden_files/REALISM-R116-FEEL-QC.md.

Round 117 (2026-12-19): body lean — walkLean/leanStep in
motion.ts, wired in explore.ts from real walk velocity
acceleration in yaw frame + ground grade; walker pitch/roll
dry ground, first-person horizon bank roll*0.35,
reduced-motion honoured. Audit: bob/breathing/footsteps/
ripples/brake-dive already existed. Pure-logic + wiring,
zero new tris/calls. QC: hidden_files/REALISM-R117-BODY-LEAN-QC.md.

Round 118 (2026-12-19): exertion feel — exertionStep/
breathFor/breathOffset/sprintFov in motion.ts, wired in
explore.ts from real walk pace; breath quickens/deepens
while running and through recovery, sprint lens +4.5 deg
(zoom/reduced-motion honoured). Audit: vehicle speed FOV,
rest breathing, bob, lean already existed. Pure-logic +
wiring, zero new tris/calls. QC: hidden_files/REALISM-R118-EXERTION-QC.md.

Round 119 (2026-12-19): sun-glare eye response — sunGlareFor
in lightingGrade.ts, wired in CityScene loop from real camera
forward vs sun direction; exposure dips (pupil constriction,
eased) + warm veil around projected sun in grade pass (cap
0.16, no blur, mono neutral), cloud/night/set-sun gated.
Audit: exposure followed time/cloud only, glare missing.
Pure-logic + shader, zero new tris/calls.
QC: hidden_files/REALISM-R119-SUN-GLARE-QC.md.

Round 120 (2026-12-19): laundry cloth flutter — clothSwayFor/
patchClothFlutter in visualPatches.ts on the instanced
clothesline mesh (balcony + roof); line/top edge pinned, hems
swing/lift in the shared wind under travelling gusts, phased
per instance/cloth, wet cloth hangs heavy; serialize re-apply
+ real-mode fabric case (was concrete default). Audit: crowns/
grass already swayed, laundry was rigid flat planes.
Pure-logic + vertex shader, zero new tris/calls.
QC: hidden_files/REALISM-R120-CLOTH-FLUTTER-QC.md.

Round 121 (2026-12-19): queued NPC horn taps — hornPatienceFor/
hornTapStep in traffic.ts; driver held behind a stopped leader
or yielding to the player taps after per-kind/per-driver
patience (tempu/moto soonest, bus/truck latest, bicycle never,
night ~2x), long cooldown + town-wide 3.5 s min gap; CityScene
pooled horn one-shot distance/pan, 85 m cap, sound gated;
pedestrians glance via existing honk(). Audit: only the
player's horn existed, NPC queues silent. Pure-logic + wiring,
zero new tris/calls.
QC: hidden_files/REALISM-R121-NPC-HORN-QC.md.

Round 122 (2026-12-19): bird flight feel — flapEffortAt/
birdClimbFor/birdBankFor/windSpeedFactor/birdCrabFor/
birdsShelter in birds.ts; altitude rides the same flap/glide
envelope as the wing shader (bursts climb, glides sink, rain
weighs both), bank from turn physics atan(v^2/gr) capped,
downwind legs faster/upwind slower, body crabs into crosswind,
circuit drifts downwind inside the park, heavy rain shelters
the flock like night roost. CityScene feeds live wind/gust/
direction/rain. Audit: birds circled at fixed height/bank in
all weather. Pure-logic + wiring, zero new tris/calls, no
shader change. QC: hidden_files/REALISM-R122-BIRD-FLIGHT-QC.md.

Round 123 (2026-12-19): reversing beeper — reverseBeepStep in
traffic.ts; a car rolling backward into its kerb spot (park
state 4) beeps as it starts to roll then every ~0.9 s (a
touch slower at night), silent while the follower guard holds
it or the manoeuvre ends, claimed cars excluded, town-wide
0.45 s gap; CityScene pooled 'reverse-beep' one-shot (950 Hz
warning tone, worldAudio cue) with distance/pan, 60 m cap,
sound gated. Audit: reverse lamp + reverse-in manoeuvre
existed, the manoeuvre was silent. Pure-logic + wiring, zero
new tris/calls, no shader change.
QC: hidden_files/REALISM-R123-REVERSE-BEEP-QC.md.

Round 124 (2026-12-19): speed-breaker / chowk approach —
breakerApproachCap/breakerLiftFor in traffic.ts; NPC vehicles
ease to a per-kind crawl at the breaker line (~6 m before a
residential/tertiary junction, where streetDetails places the
breakers) instead of carrying full cruise over them, body
lifts a few cm crossing the line, pull-away eases via accel
limits; bicycles and through roads uncapped, parked excluded.
Audit: breakers were visual only, junction yield/creep existed
only for claims/crossings. Pure-logic + wiring, zero new
tris/calls, no shader change.
QC: hidden_files/REALISM-R124-BREAKER-APPROACH-QC.md.

Round 125 (2026-12-19): rain-soaked walkers — rainHunchFor/
wetClothFactor in traffic.ts; walkers and the rigged cast hunch
forward against rain (drizzle upright, walking more than
standing, per-person varied, fallen excluded), cloth darkens
and saturates top-down as it soaks via shared uWet (stays damp
after rain eases), skin/hair smaller damp darkening. Audit:
rain pace-up and storm shelter routing existed, posture and
wet clothing did not. Pure-logic + wiring + fragment shader,
zero new tris/calls.
QC: hidden_files/REALISM-R125-RAIN-SOAK-QC.md.

Round 126 (2026-12-19): overhead wire sway — wireSwayFor/
wireSpanSeed/patchWireSway in visualPatches.ts; sagging power/
telecom spans, service drops (powerDetails.ts) and transmission
conductors (infrastructure.ts) ride the shared wind/gust model
instead of staying rigid in every wind. Per-vertex aSeed bakes
span phase + weight so attach ends stay pinned to pole/house/
tower and only mid-span moves; clear day barely stirs, storm
bows downwind and gallops with a vertical bounce; towers/walls
seed-0 pinned; serialised + real-mode re-apply. Audit: crowns,
grass and laundry already swayed, the wires against the sky did
not. Pure-logic + vertex shader, zero new tris/calls.
QC: hidden_files/REALISM-R126-WIRE-SWAY-QC.md.

Round 127 (2026-12-19): NPC windscreen wiper sweep —
npcWiperSweepFor in traffic.ts mirrored in the applyVehicleDetail
glass shader; moving NPC car/bus/truck blades sweep in live rain
(new shared visualUniforms.uRain driven per frame in CityScene,
not ground wetness), drizzle intermittent with a parked pause,
heavy rain near-continuous/faster, per-vehicle phase desync,
parked vehicles stay parked, swept sector clears R96 runnels.
Audit: player wipers (R104) and NPC rain glass (R96) existed,
NPC blades never moved. Pure-logic + fragment shader, zero new
tris/calls. QC: hidden_files/REALISM-R127-NPC-WIPERS-QC.md.

Round 128 (2026-12-19): player speed-breaker feel —
playerBreakerFeel in rideFeel.ts sampling the real placed
breakerSpots registry (streetDetails.ts); front/rear axles ride
the 0.12 m breaker profile, body lift + nose pitch by kind soak
and speed, fast crossing thumps (camera shake) instead of
floating; wired into drive/race/bike/tuk-tuk. Defect fixed:
breaker instances were yawed +PI/2, long axis along the road
instead of across it. Audit: NPCs slowed/lifted (R124), player
drove through flat. Pure-logic + wiring, zero new tris/calls.
QC: hidden_files/REALISM-R128-PLAYER-BREAKER-QC.md.

Round 129 (2026-12-19): NPC lamps in rain/fog —
npcLampLevelFor/npcBeamLevelFor in traffic.ts; head/tail/fog/
marker/plate/tape lens glow (shared uVehLamp) and the existing
instanced head/tail/beam mesh switch on in steady rain and
Terai fog instead of night-only, drizzle/clear day stay dark,
beam pool only a faint wet sheen by day, brake/reverse full.
Audit: wipers swept (R127), traffic ran dark in a downpour.
Pure-logic + wiring + fragment shader, zero new tris/calls.
QC: hidden_files/REALISM-R129-NPC-LAMPS-QC.md.

Round 130 (2026-12-19): walker umbrellas in rain (MASTER
REALISM PROMPT 1 PEOPLE) — umbrellaShareFor/umbrellaUpFor in
traffic.ts; 8-segment canopy + shaft (tag 32, +12 tris/walker,
near and far geometry) shader-collapsed when dry, a hash share
of walkers put umbrellas up once rain passes drizzle (25% to
75% in a downpour, the rest hurry bare), right arm/forearm hold
the shaft instead of swinging, canopy sways with the step,
canopy colour varies per person. Audit: weather.umbrellas()
promised umbrellas above 0.3 rain and walkers hurried/hunched/
soaked (R125) but nobody carried one. Pure-logic + geometry +
vertex shader, zero new draw calls.
QC: hidden_files/REALISM-R130-UMBRELLAS-QC.md.

Round 131 (2026-12-19): crowd eyes alive (MASTER REALISM
PROMPT 1 PEOPLE) — gazeOffsetFor in traffic.ts; instanced
crowd eyes gain sclera almond, per-person brown iris and
pupil, gaze stepping between held targets with quick
saccades (blink still closes over them, catchlight on top).
Audit: rigged cast already had stepped gaze and crowd eyes
blinked, but the crowd eye was a flat dark dot staring
straight ahead. Pure-logic + fragment shader, zero new
tris/calls. QC: hidden_files/REALISM-R131-EYES-QC.md.

Round 132 (2026-12-19): bus/truck air-brake hiss —
airBrakeHissStep in traffic.ts; a bus or truck genuinely
braking to a stop (stop line, queue, junction) exhales an
air-brake hiss as it settles below walking pace, long
per-vehicle cooldown + town-wide gap so queues never sigh in
chorus; cars/tempus/motos (hydraulic) never hiss. Pooled
'air-brake' filtered-noise one-shot (worldAudio, below
one-shot level) with real distance/pan, 70 m cap, sound-
toggle gated. Audit: horn taps (R121) and reversing beeper
(R123) existed, heavy vehicles stopped in silence.
Pure-logic + wiring, zero new tris/calls, no shader change.
QC: hidden_files/REALISM-R132-AIR-BRAKE-QC.md.

Round 133 (2026-12-19): field crop stages (MASTER REALISM
PROMPT 2 VEGETATION) — cropStageFor in visualPatches.ts;
field-scale cells read as planted rows (four bearings),
harvested stubble, fallow earth or plain green instead of
one green carpet, in stylised and real ground shaders;
park lawns/scrub/plantation rows excluded, wet ground
soaks stubble/fallow back toward green. Audit: flowering/
fruiting/flush/backlight/dew already present, fields had
only a season tint drift. Pure-logic + fragment shader,
zero new tris/calls.
QC: hidden_files/REALISM-R133-CROP-STAGES-QC.md.

Round 134 (2026-12-20): NPC diesel exhaust — npcDieselExhaust
in traffic.ts; NPC bus/truck exhale dark pooled puffs from the
real rear outlet on pull-away / hard acceleration, strongest at
pull-away speeds, near-clear at idle/cruise/braking; petrol
car/tempu/moto never. Audit: player exhaust (R78) and NPC
outlet/soot shader existed, NPC heavy vehicles pulled away in
clean air. Pooled DamageFx Points via CityScene distance/mode
gate, zero new tris/calls, no shader change.
QC: hidden_files/REALISM-R134-DIESEL-EXHAUST-QC.md.

Round 135 (2026-12-20): heat squint/sweat — heatResponseFor/
squintForPerson/sweatSheenFor in traffic.ts; in bright heat
crowd eyelids narrow (strongest facing the sun, per-person
seeded, never shut), brows lower, forehead-led sweat sheen
(no droplets); cast eyelid shells/brows share the uniform.
Eases to zero at night, cloud shade, wet ground and rain.
Audit: blink/gaze (R131), camera glare (R119), player
exertion (R118), rain-soaked walkers (R125), sky heat haze
(R114) existed; people never reacted to heat themselves.
Pure-logic + fragment shader, zero new tris/calls.
QC: hidden_files/REALISM-R135-HEAT-SQUINT-SWEAT-QC.md.

Round 136 (2026-12-20): driver hands on the wheel — driverWheelFor
in traffic.ts (MASTER REALISM PROMPT 3 VEHICLES); the windscreen
driver silhouette gains forearms and both hands riding the rim
from 9-and-3, and the cabin wheel spokes/hub turn with the real
road-wheel steer (aAnim.y, rack ratio car 2.6 / truck 3.2 / bus
3.4) instead of a static ring behind floating head/shoulders.
Audit: NPC steering angle, interiors, passenger heads, bounce/
roll/pitch, wipers, lamps, horns, beeper, breaker, dust/spray,
diesel exhaust, air-brake and wear already existed. Pure-logic +
fragment shader, zero new tris/calls.
QC: hidden_files/REALISM-R136-DRIVER-HANDS-QC.md.

Round 137 (2026-12-20): roller shutters by time of day —
shutterSchedule/shutterOpenFor in envRealism.ts; bazaar roller
shutters (detail kind 11, was a static closed panel at every
hour) roll up 06:30–09:30 and down 19:00–22:30 seeded per shop
(half-hour travel, so partial states show on the clock slider),
a subset stays half-open, a subset dips half-closed over the
early-afternoon lull, a few stay shut; below the curtain a dark
shop interior (generic shelves/counter, warm evening glow),
bottom bar + rolled drum at the open line. Audit: curtains,
glow, balcony, laundry, signboards, meter, AC, rooftop and
shop interiors already existed. Pure-logic + fragment shader
(uShopHour from CityScene.setTime), zero new tris/calls.
Also fixes R136 vertex varying vVehSteer (fragment-only
declaration broke vehicle program compile at 5cb3973).
QC: hidden_files/REALISM-R137-ROLLER-SHUTTERS-QC.md.

Round 138 (2026-12-20): dust devils in dry wind — MASTER
REALISM PROMPT 5 STREETS & GROUND; dustDevilStrength/
dustDevilFeed/DustDevil in envInteractions.ts, wired in
Explore.updateEnv into the existing pooled dust Points.
Audit: pothole/puddle mirrors, micro-stones, vendor carts,
hand pumps, vehicle/foot dust, mud/puddle spray, tyre smoke
and gust leaves already existed; stray dogs and dust devils
were truly absent — dust devil chosen (zero new tris/calls).
One rare funnel (16–28 s, ~1/min at most) forms only in dry
daylight light-moderate wind, feeds strongest on loose
dirt/soil/sand/gravel (weakly on dusty paving, never mud/
water), wanders downwind, dies in rain/wet/storm/night.
Pure-logic + pooled particles, zero new tris/calls.
QC: hidden_files/REALISM-R138-DUST-DEVILS-QC.md.
