# MAH-001 — Central Mahendranagar Bazaar: QC Report

**Date:** 2026-11-30 · **Scope:** MAH-001 only (150 m bazaar band, centre
80.180141 E, 28.965177 N — see `MAH-001-GEOGRAPHIC-REFERENCE.md`).
**Standing rule applied throughout (user, 2026-11-30):** *"i know human
isnt possible but you need to keep them as real human"* — people stay in
the scene and read as real humans as far as this engine allows; never
removed, never abstract placeholders.

## Status sequence (honest)

| Stage | State |
|---|---|
| NOT STARTED | — |
| GEOGRAPHICALLY MAPPED | ✅ 2026-11-30 (reference doc + `tools/mah001-inventory.ts`) |
| BASIC GEOMETRY COMPLETE | ✅ (AREA-001 round, 2026-11-29) |
| OBJECT DETAILING IN PROGRESS | ✅ complete (AREA-001 + this round) |
| MICRO-DETAILING IN PROGRESS | ✅ complete (this round) |
| ANIMATION IN PROGRESS | ✅ complete within engine (traffic + rigged cast populate the band; see §5) |
| QUALITY INSPECTION | ✅ this report |
| FULLY COMPLETED | ❌ **not claimed** — blocked by data limits, not code (see Remaining gaps) |

## Verification (all run 2026-11-30, agent clone working tree)

- `npm run typecheck` — clean.
- `npm test` — **248/248 pass** (13 new in `tests/bazaar.test.ts`:
  band detection, deep-detail determinism and band-gating, traffic
  density/lateral behaviour).
- `npm run build` — clean.
- `npm run bench` (demo city, the CI budget bench): **29 draw calls /
  186,636 triangles before and after** this round — unchanged, within
  budget (≤40 / ≤300,000). The demo has no bazaar band, which proves
  zero outside-band change. (Earlier rounds reported 35 / ~205k on the
  demo on 2026-11-29 under different run conditions; both within
  budget. `buildMs` exceeds its budget on this VM due to SwiftShader
  CPU rendering — pre-existing, not a regression.)
- Snapshot band cost of this round, measured headlessly: 160 deep
  shops; ≈600 added detail boxes ≈ **7.2k triangles, 0 draw calls**
  (all folded into the existing `detail-boxes` instanced mesh).
- Streamed-world render (`#world=kanchanpur`, not the budget bench):
  162 draw calls / 465,583 triangles — whole-district scale,
  pre-existing; this round adds no meshes there.

## 12-point inspection

### 1. Geographic accuracy — PASS (within data limits)
Centre and boundary computed from data (galli vertices + building
density), WGS84 recorded in the reference doc. WGS84 projection fix
(2026-11-29) applies. Remaining geographic uncertainty is upstream
(OSM/Overture offsets) — no corrections invented. Boundary disc vs real
commercial extent: UNVERIFIED (no source polygon exists).

### 2. Building coverage — PASS
All 291 band buildings inventoried with stable IDs (MAH001-BLD-001…291),
footprints/positions from data. None added, none removed, none moved.

### 3. Road connectivity — PASS
34 segments / 1,981.7 m in band, 15 junctions inventoried. Roads cross
the boundary seamlessly (15 segments); traffic junction logic unchanged.

### 4. Architectural detail — PASS (engine-limited)
Per-building variation seeded by building ID: facade/roof paint jitter,
shutter presence/height/colour (incl. faded green/rusty), display
windows where no shutter, awning presence (75%) and wider faded
palettes, signboard colour, threshold strips, light fixtures, rooftop
tanks/solar/antenna/dish/heater + deep clotheslines. No two adjacent
frontages share the same seed. Limits: facades are shader-painted
boxes, not photo-true per-building textures; no readable sign text
(plain boards, per rules).

### 5. Human realism — PASS (engine-limited, standing rule applied)
- Pedestrians populate the band: ≈99 walker slots on band paths at peak
  profile (was ≈40), on galli footpaths at 3.6–4.2 m from centreline
  (tightened from 4.0–5.1 m after measuring real frontages: median
  7.0 m, 25th percentile 4.2 m — the old line clipped the tightest
  shopfronts).
- Rigged cast: street routes now prefer the bazaar — 4 of 4 routes
  touch the band (was 0 of 4). Cast heights 1.64–1.90 m, skeletal walk
  animation, building colliders (turns around, no wall clipping).
- Proportions: instanced walkers 1.73 m base (head ≈1:6.7), height
  0.92–1.08×, build 0.9–1.12× — adult, not chibi. Two skin tones;
  clothing from a widened everyday palette in the band (kurta/sari/shirt
  colour blocks). Walking speed 1.1–1.6 m/s. Feet on ground plane
  (path heights; band is flat Terai). Riders seated on
  motos/bicycles/tempus (geometry includes riders; moto riders wear
  helmets).
- Limits, plainly: stylized low-poly humans, no facial detail, no
  enter/leave-shop behaviour (walkers pass shopfronts on the footpath;
  PeopleManager idlers are park-anchored). Shadows: instanced walkers
  do not cast (on-demand shadow maps; moving instances excluded by
  design) — rigged cast does.

### 6. Vehicle realism — PASS (engine-limited)
≈304 vehicles on band paths at peak (moto 182, tempu 82, bicycle 24,
car 12, truck 3) vs ≈203 before; kind mix from the app model
(residential: moto 60%, tempu 27%). Correct scale, wheels on ground
(lane placement on path heights), riders/drivers where the system
supports them. Parked bikes/cars at frontages (existing systems,
verified in code). Limits: low-poly bodies, no per-vehicle damage/wear
beyond vertex-colour dust.

### 7. Vegetation / terrain — PASS (data-limited)
14 real OSM trees in band, mature-scale crowns in the band (AREA-001).
Terrain is flat Terai plain per data; ground/soil shaders from
AREA-001 unchanged. Tree species UNVERIFIED (no tags).

### 8. Materials / lighting — PASS (engine-limited)
All 4 colour modes (Colour/Monochrome/Realistic/Pixel) untouched and
working — this round changed geometry + instance colours only.
24 h sun cycle, lit windows at night, lamp pools on band streets
(existing). New light fixtures are visual boxes only — no per-shop
dynamic lights exist in this engine (stated plainly).

### 9. Animation — PASS (engine-limited)
Traffic (vehicles + pedestrians), rigged cast walk/idle, tree sway,
water glint — all pre-existing systems verified to populate the band.
No new animation system built, per task constraints.

### 10. Aerial + ground views — PASS
Camera modes verified in code (map/walk/fly/helicopter/jet/race/
tuk-tuk/bike; walk third-person). Six waypoints recorded in the
reference doc (§8) with WGS84 coordinates for future flythroughs.
Detail tiers (700 m / 200 m small-detail) keep aerial views clean.

### 11. Boundary continuity — PASS
No seam: roads/traffic/people continue across the disc edge; only
detail density steps down. AREA-002 park band does not overlap
(≈30 m gap). Paint jitter and deep detail are strictly band-gated —
demo bench parity (29/186,636 before = after) proves zero change
outside the band.

### 12. Save / backup — PASS (process)
Work sits in the agent clone working tree, uncommitted per standing
instructions (no commit/push without the user's word + Pradip
notification; main via PR only). Inventory is reproducible:
`npx tsx tools/mah001-inventory.ts`. `AREA-PROGRESS.md` was not
modified by this round (out of scope) — parent agent to record
MAH-001 status there.

## Code changes (this round)

| File | Change |
|---|---|
| `src/scene/details.ts` | Deep shopfronts (awning variation, wider palettes, threshold strips, light fixtures), shutter height/colour variation + placement return, new `displayWindow` (frame+glass, cap 400), deep rooftop clotheslines — all folded into `detail-boxes`, 0 new draw calls |
| `src/scene/buildings.ts` | Per-building facade/roof paint jitter in band (id-hash seeded); deep wiring (shopFront/rollerShutter/displayWindow); rooftop deep flag |
| `src/scene/traffic.ts` | Optional `bazaarCentre`; band vehicle boost +0.24; band pedestrian want ×1.8; band footpath lateral 3.6–4.2 m; wider `BAZAAR_CLOTHES` palette |
| `src/scene/people.ts` | Street routes prefer bazaar-touching routes (same eligibility, same cap of 4) |
| `src/scene/CityScene.ts` | Passes `bazaarCentre(data, proj)` to `Traffic` |
| `tools/mah001-inventory.ts` | New: reproducible MAH-001 inventory generator (not in app bundle) |
| `tests/bazaar.test.ts` | New: 13 tests (band detection, deep detail, traffic behaviour) |

Verified-existing small objects (no change needed): vendor carts at
bazaar frontages (`buildCity.vendorAnchors`), parked bikes, dustbins,
cafe seating (anchors at food POIs — none in the snapshot band, so
inactive there; active in the streamed world), hand pumps (kept, per
user instruction).

## Remaining gaps (why FULLY COMPLETED is not claimed)

Data-limited (need better source data, not more code):
1. Building heights/levels are heuristic for 290/291 band buildings
   (up to 5 levels where the catalogue says 2–4 storeys).
2. No shop/business identity per building (all `kind: "yes"`); shop
   treatment follows the tube+frontage signal, not ground truth.
3. No POIs inside the snapshot band (market/cafes exist in the real
   bazaar and in the streamed world, not in this snapshot).
4. Road surfaces untagged; tree species untagged; exact pole
   positions unmapped.
5. Real bazaar boundary extent UNVERIFIED (disc is the working
   boundary).

Engine-limited (beyond this stylized engine's ceiling):
6. No photo-true facades, no facial detail on people, no per-shop
   dynamic lights, no enter/leave-shop behaviour.
7. Rooftop clotheslines share the 300 cap with balcony clotheslines;
   in the full snapshot build the cap is already saturated, so deep
   rooftop clotheslines appear only in smaller/streamed builds.
8. Light fixtures may visually touch awnings on some frontages
   (centimetre-scale overlap at 2.45–2.65 m) — cosmetic, noted.

MAH-002 and all other areas were **not** touched, per instruction.
