# Phase 2 data provenance handoff — Bhimdatta

**Checked:** 2026-11-29  
**Area:** Mahendranagar bazaar, Bhimdatta, Kanchanpur, Nepal  
**BBox:** `28.9604,80.1739,28.9676,80.1821` (south, west, north, east)

## Deliverables

- Extended `tools/gob-index.mjs` with URL-list/output options while preserving its Vietnam defaults; `tools/lib/gob.mjs` now reads the Vietnam and Bhimdatta indexes. The height CLI reports a neutral no-coverage error instead of implying only Vietnam is indexed.
- Added the verified Nepal tile URL and header index, plus `public/heights/bhimdatta.json`, `public/heights/bhimdatta.bin`, and the Bhimdatta entry in `public/heights/index.json`.
- Added offline height-application tests and [bhimdatta-height-sample.json](../tests/fixtures/bhimdatta-height-sample.json), with OSM- and Overture-sourced footprints.
- No snapshot, region/configuration, UI, or traffic files were changed. The Phase 1 snapshot remains untouched for Muse's explicit height-enriched regeneration.

## Google Open Buildings coverage

Google's [Open Buildings 2.5D Temporal dataset](https://sites.research.google/gr/open-buildings/temporal/) lists Nepal among its covered countries. The official 2023 manifest for S2 cell `39` and `EPSG:32644` is [39_EPSG_32644_2023_06_30.json](https://storage.googleapis.com/open-buildings-temporal-data/v1/manifests/39_EPSG_32644_2023_06_30.json). Its intersecting GeoTIFF, [tile_ChMI0VKq3N4.tif](https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/39a1c_2023_06_30/tile_ChMI0VKq3N4.tif), is `EPSG:32644` and has bounds `408576,3192868,421076,3205368` metres. The selected bbox transforms to approximately `419506,3203874,420310,3204677`, so this one tile fully covers the selected area.

The local grid at [bhimdatta.json](../public/heights/bhimdatta.json) and [bhimdatta.bin](../public/heights/bhimdatta.bin) was generated from that tile at 2 m spacing. It is 400 × 399 cells (319,200 bytes); 41,832 cells (26.21%) contain a height after applying the dataset's building-presence threshold of 0.5. Among non-zero cells, the median is 5.5 m, the 90th percentile is 10 m, and the maximum is 29.5 m.

Applying this grid to the pinned 1,830-building OSM/Overture snapshot yields a sampleable height for 1,368 of 1,827 heuristic-height footprints (74.9%). The other 459 remain heuristic; the 3 OSM-tagged heights are retained. The footprint sources in the snapshot are 1,482 OSM and 348 Overture.

The source is the 2023 prediction; the output grid spacing does not imply 2 m accuracy. Google documents an effective resolution of about 4 m despite 0.5 m raster pixels, uncalibrated presence confidence, possible imagery misalignment, and a 1.5 m mean absolute error evaluated only in North America, Europe, and Japan—not Nepal. The height band is relative to local ground, not absolute elevation. The grid masks height where presence is below 0.5 and samples one raster pixel per 2 m cell, so narrow/edge footprints may be missed or shifted.

The GeoTIFF is from the public Google Cloud Storage dataset. Google offers the dataset under either [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) or [ODbL 1.0](https://opendatacommons.org/licenses/odbl/); this project uses CC BY 4.0 attribution. Index inputs and generated coverage metadata are kept separately at [gob-npl-bhimdatta-2023-urls.txt](../tools/data/gob-npl-bhimdatta-2023-urls.txt) and [gob-npl-bhimdatta-2023-index.json](../tools/data/gob-npl-bhimdatta-2023-index.json). Rebuild with:

```bash
node tools/gob-index.mjs --urls ./data/gob-npl-bhimdatta-2023-urls.txt --out ./data/gob-npl-bhimdatta-2023-index.json
npm run heights -- --id bhimdatta --name "Bhimdatta (Mahendranagar) Bazaar, Kanchanpur" --bbox 28.9604,80.1739,28.9676,80.1821 --cell 2
```

The pinned, offline test inputs are [bhimdatta-height-sample.json](../tests/fixtures/bhimdatta-height-sample.json) and the bundled height grid. They include sample footprints from both OSM- and Overture-sourced records; the tests do not access the network.

## Handoff to Muse

The shared data ID and bbox remain `bhimdatta` and `28.9604,80.1739,28.9676,80.1821`. When the Phase 1 profile/preview integration is ready, regenerate the enriched snapshot explicitly with the bundled grid:

```bash
npx tsx tools/snapshot.ts --id bhimdatta --name "Bhimdatta (Mahendranagar), Kanchanpur" --bbox 28.9604,80.1739,28.9676,80.1821 --heights bhimdatta
```

Check the reported height-source counts and retain remaining heuristic values as estimates. `--heights` also runs raster-based building synthesis; review the resulting building count and preview before accepting it. Do not treat the Phase 2 raster statistics as ground-truth accuracy.

## Footprint visual check

A 1000 × 1000 px [Esri World Imagery export](https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=80.1739%2C28.9604%2C80.1821%2C28.9676&bboxSR=4326&imageSR=4326&size=1000%2C1000&format=jpg&f=image) was inspected for the same bbox on 2026-11-29. The service's citation query at the sample centre identified Vantor Vivid imagery dated 2025-02-19, 0.31 m nominal resolution, and 5 m stated accuracy. In a roughly 137 × 155 m sample block (`80.1776–80.1790 E`, `28.9638–28.9652 N`), 12 selected snapshot outlines were overlaid on the visible rooftops; they generally align with the roof clusters. This is a qualitative sanity check only, not a measured omission/commission rate: the stated 5 m accuracy is material for small buildings, and the raster is not archived in the repository. The service attribution is “Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community”; view the imagery under the [World Imagery service terms](https://goto.arcgisonline.com/maps/World_Imagery).

No downloadable Bhimdatta municipal orthophoto with a verifiable license was confirmed in this pass. The Nepal National Geoportal could not be retrieved from this environment. An official orthophoto and its terms remain an open validation source; the Esri imagery is not treated as an authoritative survey.

## Remaining uncertainties

- The 2023 height product is a model estimate, not surveyed building height; local accuracy has not been validated.
- The imagery overlay is qualitative; a licensed, date-known orthophoto is still needed for a rigorous footprint audit.
- OSM/Overture footprint completeness is not established by the height-grid coverage statistic. A building can have a height raster signal without an OSM/Overture footprint, and vice versa.
- Re-run the comparison after any change to the bbox or snapshot; do not extend these findings to all of Bhimdatta or Sudurpashchim.

## Validation

- Node 26.12.1: `npm run build` passed, including TypeScript checking; `npm test -- tests/heights.test.ts` passed (15/15).
- Node 20.20.2: typecheck and build passed; the full suite passed (78/78) with `--maxWorkers=4`.
- The full suite on Node 26.12.1 passed 76/78. Two unrelated tests in `tests/explore.test.ts` fail because their canvas mock has no `setAttribute`; these files were not changed for Phase 2.
