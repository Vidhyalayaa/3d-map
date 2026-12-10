# FWU free data layers beyond 3D (checked 10 Dec 2026)

Main area only: Far Western University, Mahendranagar, centre 28.9548, 80.1777.

## Terrain / elevation (actual, sampled)
- Open-Meteo elevation API (Copernicus DEM based), sampled 10 Dec 2026:
  centre 215 m; north 217 m; south 213 m; east 215 m; west 214 m.
  => campus is effectively flat Terai, ~4 m variation across 600 m. Model stays flat; no fake hills.
- Note datum difference vs Google Earth readout 231-238 m; do not mix datums.
- Upgrade path: NASA SRTM GL1 30 m / Copernicus GLO-30 via Microsoft Planetary Computer STAC (free, no key), OpenTopography after Deep activation (expires ~16 Dec 2026).

## Canopy / land cover (actual tile identified)
- ESA WorldCover 10 m 2021 v200, CC BY 4.0. Tile covering FWU verified via Planetary Computer STAC search 10 Dec 2026: `ESA_WorldCover_10m_2021_v200_N27E078` (bbox 78-81E, 27-30N).
- Use: tree-cover class density around campus boundary/park vs built-up bazaar; replace synthetic canopy clumping with sampled class fractions next pass. Pixel sampling of the COG not done this pass (gap).
- Sentinel-2 L2A 10 m via Earth Search STAC (free COGs) for NDVI/greenness seasonal check; query returned no usable scene list this pass (gap, retry with wider date/cloud window).
- ICIMOD NLCMS Nepal land cover 30 m 2000-2022 also free with citation.

## Heat / land-surface temperature (path, not sampled)
- Landsat 8/9 thermal (TIRS, 100 m native) via USGS/AWS open data, free. At 100 m the whole campus is ~6x3 pixels: useful only for town-scale heat (bazaar hot vs fields/park cool), not per-building. Do not fake per-roof heat.
- ECOSTRESS (NASA, ~70 m) similar limit. Record as town-scale layer only.

## Historical imagery
- Google Earth imagery dated 17 Jan 2025 (dry season) used for geometry. Historical slider in Earth Pro/web can show campus growth; not captured this pass (gap). School of Engineering estd. 2014 per sign in place photos, so pre-2014 imagery should show no engineering complex — verify before modelling any historical state.

## User-uploaded place photos (reference only, not downloaded into product)
Descriptions from search-indexed photo summaries, 10 Dec 2026; originals remain owners' copyright, links only:
- Engineering block: pale turquoise/light-blue multi-storey, dark-blue reflective glass curtain section on one corner, barred windows on older wing, purple "School of Engineering" sign (English+Nepali), metal gate, low turquoise wall, brick walkway, entrance steps, arched walkway, flat roofs with water tanks, low wall in large green plot.
  - https://www.facebook.com/Bdhanbahadur/posts/pfbid02FySwmMhj4embzZznhs6RLJhkmcjfvXgn7csHkJ7YZPukBd7JAPpGQmmsDfegoXjwl
  - https://www.facebook.com/bibek.nepal.73113/posts/pfbid02vBMLkrqJ67tKYSsHdBSE6ed1Kyq3LiZbzbk3VYfzCi6sz7mJqDo5Ej6hfaPiddwPl
  - https://www.facebook.com/bibek.pant2/posts/pfbid03pAG51xGZxHq2XSsMW2KUm6p62tXYD5EFrioweqdoaGxnduffREnyHYFbs7ngYiUl
  - Drone aerials: https://www.facebook.com/reel/1003252939253240/ and https://www.facebook.com/reel/1096720232705387/
- Applied to model this pass: turquoise engineering walls (was cream), glass curtain corner + floor bands, purple sign band (no invented text geometry), steps, brick walkway, metal gate bars in low turquoise front wall, arched-walkway columns + canopy.

## Gaps
WorldCover pixel sampling, Sentinel-2 scene pull, Landsat LST sampling, Earth historical capture, exact storeys/windows, gate signage text, canopy-hidden buildings, OSM Overpass (IP banned on VM; use Overture/Planetary Computer instead).

## Sampled 10 Dec 2026 (this pass)
- WorldCover N27E078 COG pixel sample (rasterio window read, ESA S3 public):
  campus bbox 2812 px: tree 58.4%, grassland 15.3%, cropland 18.7%, built-up 7.3%, bare 0.2%.
  1 km box: tree 46.0%, cropland 35.2%, built 15.1%, grass 3.7%.
  Bazaar NE box: built 50.2%, tree 43.2%, cropland 4.3% — density gradient confirmed.
- Sentinel-2 L2A via Earth Search STAC, no key: latest clear S2A_44RMT_20261208_1_L2A
  (8 Dec 2026, cloud 0.0%). Campus NDVI mean 0.49, median 0.51, >0.3 on 93.9%, >0.5 on 52.3%.
- Applied: greener olive fields (not straw), denser informal tree clusters (46->84),
  ground patch variation, FWU_LANDCOVER constant in fwu.ts.
- Minute detail pass: rooftop drum clusters (black/blue, lids, ribs, count by roof area),
  window mullions, AC boxes, downpipes.
