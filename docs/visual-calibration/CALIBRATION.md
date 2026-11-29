# Bhimdatta visual calibration — measured from satellite imagery

Date: 2026-11-29. Prepared by Muse at the project owner's request, as input
for the Phase 3 visual profile. This document measures; it changes no code
and no snapshot data.

Area: the shared Phase 1 bbox — south 28.9604, west 80.1739, north 28.9676,
east 80.1821 (about 800 × 800 m, 63.8 ha, Mahendranagar bazaar and the
residential blocks around it, including the triangular park).

## Method

- Imagery: Google satellite tiles stitched at zoom 19 (0.26 m/px) for the
  full bbox, plus a zoom 20 clip (0.13 m/px) of the centre 300 × 300 m.
  Esri World Imagery has no zoom 19 data for Mahendranagar (placeholder
  tiles only), so it was not used. Imagery is reference material for this
  calibration only — do not ship it in the app.
- Sampling frame: the 1,830 building footprints of
  `public/snapshots/bhimdatta.json`. Each footprint's interior pixels
  (eroded ~0.5 m to avoid edges) were classified in HSV space. Shadowed
  pixels (value < 0.16) were excluded first — the imagery was taken at low
  sun and the first pass misread shaded concrete as blue tin (55%); the
  corrected pass requires blue pixels to be bright, saturated and strongly
  blue-dominant. Validation: random sample chips per class
  (`clips/check_*.jpg`) and a full annotated overlay
  (`clips/annotated_roof_classes.jpg`) were eyeballed against the imagery.
- Per-building results are in `measurements.json` (class, colour fractions,
  shadow share per building ID).

## Roof colours — measured

| Class | Buildings | Share | Sunlit median colour |
| --- | ---: | ---: | --- |
| Grey concrete (flat RCC) | 1,035 | 56.6% | #91959e |
| Blue tin (CGI sheet) | 416 | 22.7% | #59718a |
| Dark roof (weathered metal / shaded concrete, unresolved) | 245 | 13.4% | #404c5f |
| White / light painted | 119 | 6.5% | #d3d5d1 |
| Red / rust | 9 | 0.5% | #e59180 |
| Green tin | 5 | 0.3% | — |
| Shadowed / obscured | 1 | 0.1% | — |

Reading of the table:

- Coloured CGI tin is 23.5% of roofs and is essentially always pitched.
  Blue dominates it almost completely; red and green tin are rare in this
  area, and the few red roofs are mostly large institutional spans.
- Flat/light concrete is about 63% (grey + white). Together with the dark
  class, pitched roofs are at least 23.5% and plausibly up to ~35% if much
  of the dark class is weathered sheet metal.
- The sunlit medians are altitude-desaturated. At street level in the app,
  use slightly more saturated versions (e.g. blue CGI nearer #3f6ea6).

## How the app compares today

The snapshot's current styling, assigned by heuristic:

- Roof colours: ~87% beige/grey tones (#d8d2c4, #c9c2b5, #e4dccb, #cfc8b8,
  #bdb7ab), blue #3f7fbf on 65 buildings (3.6%), red tones on ~135 (7.4%).
  Measured reality: blue should be ~23% (about 6× more) and red ~1%
  (about 7× less). The palette is the single largest visual mismatch.
- Roof shapes: flat 1,206 (66%), gabled 456 (25%), hipped 168 (9%).
  The pitched total (34%) is inside the measured plausible range; the
  colour split inside it is what is wrong.

## Recommended Bhimdatta profile values (Phase 3 input)

- Roof colour distribution: blue CGI 23%, grey concrete 50%, white/light
  7%, dark weathered 13%, red 1%, green <1%, remainder mixed grey.
- Roof shapes: flat with parapet ~60–65%; pitched ~25–30% (gabled dominant,
  hipped minority), pitched roofs take the tin colours above.
- Footprints: median 69 m², middle half 38–125 m². Buildings cover 25.7%
  of the land; density ≈ 29 buildings/ha.
- Rooftop furniture (visible throughout the zoom 20 clip): black plastic
  water tanks and small stair bulkheads on most flat roofs; parapets are
  the norm. These two items would do more for realism than any texture.

## Trees and vegetation — measured

- Green cover: 4.2% of the bbox on a strict sunlit-canopy test, 5.6% with a
  shadow-tolerant test (`clips/annotated_vegetation.jpg`). The imagery is
  dry-season with long shadows, so treat these as floors, not totals.
- Distinct crowns of 7–120 m²: 520 (strict) to 673 (shadow-tolerant);
  median crown 16 m², i.e. about 4.5 m across. That is roughly 8–11
  separable crowns per hectare, before counting merged canopy.
- The snapshot currently contains 0 trees. For procedural planting:
  gardens and plot edges in the residential blocks, rows along the
  triangular park's edges and paths (clearly visible in the centre clip),
  and scattered street trees — sparse in the dense NE grid colony, denser
  in the western blocks.

## Detail notes from the zoom 20 centre clip

- The bazaar core is 2–4 storey attached rows along the main roads;
  ground floors read as commercial (awnings, signboards) — worth a
  shopfront treatment on the main-road frontages.
- Flat roofs carry visible clutter: tanks, bulkheads, laundry lines,
  occasional solar panels. A light clutter pass sells scale.
- The triangular park is a real landmark inside the bbox: tree rows,
  internal paths, open dry grass. It should be modelled as a park, not
  generic grass.
- A handful of large institutional roofs (school/hospital scale, red and
  blue spans) sit north of the centre — candidates for hand-checked
  landmarks rather than procedural styling.

## Limits — read before using these numbers

- Single-date, dry-season, low-sun imagery. Colours and vegetation are
  approximations for profile tuning, not per-building truth.
- Footprints (OSM/Overture) and imagery come from different dates; a small
  minority of footprints fall on vegetation or roads in the imagery.
- Heights and storey counts cannot be measured from nadir imagery. That
  remains Phase 2 (Copilot) with Google Open Buildings.
- The dark-roof class (13.4%) is genuinely unresolved from above; a short
  street-level photo pass in the bazaar would settle it.
- Option for the integration owner: `measurements.json` holds a measured
  roof class for every snapshot building ID, so the snapshot's roof
  colours could be re-baked from measurement instead of palette chance.
  That edits snapshot data and was not done here.

  Update (2026-11-29): the owner then directed that re-bake, and it has
  been applied — see the addendum in `docs/PHASE-1-HANDOFF.md`. Roof
  colours/shapes in the snapshot now follow the classes in
  `measurements.json`, and 673 trees were added at the measured crown
  centroids. Heights were not changed.

## Files

- `clips/overview.jpg` — the full bbox at zoom 19.
- `clips/grid_r1c1.jpg` … `grid_r3c3.jpg` — nine native-resolution clips,
  rows north→south, columns west→east.
- `clips/bazaar_centre_z20.jpg` — centre 300 × 300 m at zoom 20.
- `clips/annotated_roof_classes.jpg` — footprints outlined by measured
  class (blue = blue tin, white = grey concrete, yellow = white, magenta =
  dark, red = red/rust, green = green tin).
- `clips/annotated_vegetation.jpg` — shadow-tolerant green mask (green)
  over footprints (grey).
- `clips/check_blue_tin.jpg`, `clips/check_grey_concrete.jpg` — random
  validation chips with footprint outlines.
- `measurements.json` — per-building classes and all summary numbers.
