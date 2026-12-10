# Mahendranagar trees + homes — reference notes, 10 Dec 2026

Deep's instruction: Google Earth first, picture of Mahendranagar, then
make it very realistic from that picture. Earth capture runs as a
separate browser task; this pass used Earth-style tilted-satellite
evidence plus the sources below. Visual reference only; no Google
tiles scraped into the product, all assets procedural/original.

## What the reference shows
- Low-rise town: mostly 1–3 storey houses, bazaar shop-houses 2–3.
  Wide tree-lined streets, spacious plots, compounds/yards.
- Roofs: flat RCC with parapet is the urban norm (rooftop terraces,
  laundry); low houses carry pitched CGI tin in blue/red/grey/green.
- Walls: brick/plaster in cream, white, pale yellow, faded pink,
  light blue — earthy, sun-faded, not candy pastel.
- Trees: dense mixed canopy — broad mango/peepal shade crowns, round
  neem-like crowns, slim columns, palm and small yard trees; deep
  dusty greens, irregular roadside spacing, trees inside compounds.

## Sources
- Wikimedia Commons, Mahendranagar Bazaar panoramio photo (2011):
  https://commons.wikimedia.org/wiki/File:Mahendranagar_Bazaar,_Bhimdatta_10400,_Nepal_-_panoramio_(2).jpg
- Nepal News photo feature, Mahendranagar planned city:
  https://english.nepalnews.com/s/gallery/mahendranagar-king-mahendras-vision-of-a-planned-city-photo-feature/
- Atlas Lume Bhimdatta overview (low-rise, tree-lined, porches,
  pitched monsoon roofs, earthy brick/cement):
  https://atlaslume.com/2026/11/25/bhimdatta-nepal-border-identity-and-daily-rhythm-in-the-shadow-of-the-himalayas/?lang=en
- Nepal house construction: RCC flat roof most common urban, sloped
  CGI rural, compound wall/gate standard:
  https://gharpurja.com/blog/how-much-does-it-cost-to-build-a-house-in-nepal
- Rana Tharu vernacular, far-western Nepal (Kanchanpur):
  https://www.academia.edu/112639538/Vernacular_Architecture_Exploring_the_Architectural_Characteristics_and_Changes_in_Traditional_Settlements_of_Rana_Tharu_from_Far_Western_Nepal

## Gaps (honest)
- Google Earth tilted capture pending from browser task; re-check
  roof colour proportions and canopy density against it next pass.
- Headless screenshot stuck on loading screen (swiftshader); before/
  after visual proof needs Deep's Mac at localhost:5173 or a GPU run.
- Compound walls, gates, parapets, rooftop water tanks not yet
  modelled; palm frond geometry not yet distinct.

## Free data vs synthetic (Deep question, 20:03 NPT)
Answer: both. Real free data for shape/place, synthetic seeded
procedural variation where real data has no detail. Never present
synthetic as measured.

| Source | Use for Mahendranagar | Licence / access | Limit |
|---|---|---|---|
| OpenStreetMap | roads, buildings, trees, parks — ALREADY USED | ODbL, free, attribution | sparse tags/heights in Bhimdatta |
| Overture Maps | building footprints + heights — ALREADY USED | CDLA-Permissive / ODbL parts, free tiles | heights modelled, not surveyed |
| Microsoft Global Building Footprints | missing house footprints | ODbL, free download | footprint only, no height/roof |
| NASA SRTM (via OpenTopography) | terrain elevation | public domain; OpenTopography API key — Deep activation pending, expires ~16 Dec | 30 m grid, flat Terai so subtle |
| ESA Sentinel-2 | land cover / vegetation density, roof colour sampling | free, Copernicus, registration for some hubs | 10 m pixels, no single houses |
| ESA WorldCover | tree/grass/built-up classes | free CC-BY | 10 m, class level only |
| NASA Landsat | long-term land change | public domain, Earthdata login | 30 m, too coarse for homes |
| Google Earth/Maps | visual reference only | terms: no tile scraping into product | reference, not a data source |

Tonight used: OSM + Overture (already in code) for real footprints/
roads/trees; synthetic deterministic seeded variation (hash of
building id, rng 1234 trees) for facade/roof colour, roof form,
storey guess, tree species/size — clearly synthetic. Next real-data
step: Deep activates OpenTopography, then SRTM terrain; Sentinel-2
sample for canopy density per block.
