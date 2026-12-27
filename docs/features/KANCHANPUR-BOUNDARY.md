# Fixed Kanchanpur game-world boundary

Retrieved on **2026-11-29**. The game asset is [`public/world/kanchanpur.geojson`](../public/world/kanchanpur.geojson).

## Source and identity

The geometry is the polygon returned by OpenStreetMap's Nominatim service for **Kanchanpur District, Nepal**, not the smaller Bhimdatta Municipality. The identity was separately checked against the [OpenStreetMap relation API](https://api.openstreetmap.org/api/0.6/relation/4586286.json):

- [OSM relation 4586286](https://www.openstreetmap.org/relation/4586286)
- `name:en = Kanchanpur District`
- `boundary = administrative`, `admin_level = 6`, `type = boundary`
- `wikidata = Q28981`
- Nominatim classified the result as `county`, place rank 12, within Sudurpashchim Province, Nepal.
- Relation metadata at retrieval: version **34**, timestamp **2023-06-19T07:42:25Z**. This timestamp describes the relation's version, not necessarily the latest edit of every member way or a survey date.

Geometry request: [Nominatim district search with polygon output](https://nominatim.openstreetmap.org/search?q=Kanchanpur%20District%2C%20Nepal&format=geojson&polygon_geojson=1&limit=3). One request was used to obtain the polygon; there is no runtime dependency on this search API.

## Asset contract

The file is a single GeoJSON **Feature** with a **Polygon** geometry in WGS84 longitude/latitude degrees. Its actual polygon coordinates are retained; no rectangle substitutes for the district shape and no simplification was applied locally.

Standard GeoJSON `bbox` order is **west, south, east, north**:

```json
[80.0570812, 28.5507237, 80.5572489, 29.1373657]
```

For the application's `BBox` type:

```ts
{ south: 28.5507237, west: 80.0570812, north: 29.1373657, east: 80.5572489 }
```

The polygon contains **1,023 coordinate positions** including ring closures. The Bhimdatta/Mahendranagar spawn at `[80.178, 28.964]` passed a point-in-polygon inclusion check. Use the actual polygon for world inclusion and the bbox only for extent, indexing, and broad-phase checks.

SHA-256 of the saved asset: `86c52b1ff8fd5a65d028b3112160ddd0b7cbe80cb1fba72973aa7f6c638ed063`.

## License and accuracy

Boundary data is © OpenStreetMap contributors, under the **Open Database License (ODbL) 1.0**. Keep [OpenStreetMap attribution](https://www.openstreetmap.org/copyright) visible in the game and retain the asset's source metadata when redistributing it. [Nominatim's usage policy](https://operations.osmfoundation.org/policies/nominatim/) applies to API access; this app should serve the downloaded asset locally rather than repeat the district search at startup.

This is a community-maintained mapped boundary suitable for defining a game-world footprint. It is **not a legal, cadastral, surveyed, or authoritative government boundary**, and it is not evidence that the whole district has building, height, terrain, or road data available. A game can use this fixed shape while progressively loading separate spatial tiles.

A geoBoundaries alternative was checked but not used: its current Nepal ADM2 metadata described a 2006, 75-district layer derived from Wikimedia Commons raster district imagery. The OSM polygon provides more locally detailed geometry and an explicit district relation for this purpose; neither is represented here as a verified government survey.
