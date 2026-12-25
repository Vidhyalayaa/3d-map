# Place navigation, labels and SVG UI

Implemented 2026-11-29. This supersedes the earlier limitations that search was hidden and POI labels were only attached to the starting sector.

## Player flow

The floating header now has a Kanchanpur search field. Typing shows matches from resident POIs, named roads and named buildings. Submit with Enter or the search icon to query the mapped district beyond resident sections. Search also accepts latitude, longitude inside Kanchanpur. Results prefer available English/Latin names and retain native source names when no English form exists.

Select a result to pin it. The destination card shows its mapped name and distance; the district locator marks the target separately from the player. **Travel here** loads the destination's section and starts walking on a nearby safe street. **View pin** loads the area and opens an overview. Clear removes the pin; travel can be cancelled. Section loading follows the target while travel is in progress instead of being cancelled by the previous player position. Travel-mode entry now uses the current destination/location rather than always resetting to Bhimdatta.

Names are from map sources; unmapped names are not fabricated. Source coverage and alternate spellings can still affect search results.

## Labels

Base and streamed sections attach POI and named-street labels; eviction removes their labels. The renderer prioritizes destinations/POIs, deduplicates names, applies distance and screen-spacing checks, and caps visible place labels at 30 to avoid clutter. OpenFreeMap reads broader POI, settlement and street-name layers, preferring English then Latin then native names. Pins work beyond the initial snapshot and are preserved when the regular location pin updates.

## Interface

Locally authored outline SVG icons replace emoji mode, camera, weather and toolbar controls. The header, result list, destination card and controls share the same dark/purple treatment and accessible button labels. No external icon font or new dependency is required.

## Search provider decision and restrictions

The project retains its existing Nominatim provider for explicit, low-volume district searches. This is a deliberate development-provider choice, not an autocomplete integration. See the official policy: https://operations.osmfoundation.org/policies/nominatim/ . Remote requests start at least 1.1 seconds apart, cache results for 24 hours, and use bounded Nepal queries plus exact district filtering. Typing suggestions are local only. The browser supplies its HTTP Referer; attribution is displayed in the search panel. Before public multi-user deployment use a provider/proxy with application identification/contact and a shared request budget appropriate for that usage. The endpoint can be changed without rebuilding using `meta[name="place-search-endpoint"]`, or through `VITE_PLACE_SEARCH_URL`; an empty meta value disables remote search.

## Validation

- 124/124 tests pass across 24 files; production build and TypeScript checking pass.
- Search tests cover bounds/country parameters, English names, finite coordinates, cancellation, throttling, cache, deduplication and local fallback.
- Scene tests cover destination pins beyond the original sector, pin preservation, clearing and moving the overview without rebuilding the scene.
- Walking-spawn regression selects streets near a destination 10 km from the original origin.
- Browser found Daiji via district search, pinned it 9.7 km away, loaded its section and arrived within 8 m of the marker. Bedkot Road appeared in the new location; Eye Hospital, Kumari Bank and other names appeared near the start. All 12 dock controls were rendered with SVG icons.

Main files: `src/ui/icons.ts`, `src/world/placeSearch.ts`, `src/data/openfreemap.ts`, `src/scene/CityScene.ts`, `src/scene/walkSpawn.ts`, `src/scene/explore.ts`, `src/main.ts`, `src/style.css`, `openstreetmap/index.html`.
