# Travel Mode & UI Icons

The custom hand-drawn icon paths have been replaced with official open-source icons
downloaded from the internet.

## 1. Lobby travel-mode icons (images)

- Icon set: **OpenMoji** (https://openmoji.org) — colour SVG artwork, rendered to 256×256 PNG and optimized to WebP (the repo's tracked icon format).
- License: **CC BY-SA 4.0** (see `public/assets/icons/mode-icons-LICENSE.txt`).
- Files: `public/assets/icons/mode-<id>/mode-<id>.webp` (one file per mode).
- Used in `src/ui/Lobby.ts` (`MODE_ART`, `modeArt()`), displayed at 58×58 px in each mode card.

| Mode id | File | OpenMoji code | Meaning |
|---|---|---|---|
| `walk` | `mode-walk/mode-walk.webp` | `1F6B6` | person walking |
| `bike` | `mode-bike/mode-bike.webp` | `1F3CD` | motorcycle |
| `helicopter` | `mode-helicopter/mode-helicopter.webp` | `1F681` | helicopter |
| `jet` | `mode-jet/mode-jet.webp` | `2708` | airplane |
| `race` | `mode-car/mode-car.webp` | `1F3CE` | racing car |
| `tuktuk` | `mode-tuktuk/mode-tuktuk.webp` | `1F6BA` | auto rickshaw |

Source SVGs: `https://cdn.jsdelivr.net/gh/hfg-gmuend/openmoji@master/color/svg/`.
The previous custom artwork was replaced; the unused `-on-dark` / `-on-light` PNG variants were removed.

## 2. UI icons (inline SVG)

- Icon set: **Lucide** (https://lucide.dev), npm package `lucide-static` v1.96.0.
- License: **ISC** (see `public/assets/icons/ui/LICENSE-lucide.txt`).
- Generated source: `src/ui/icons.ts` (do not edit paths by hand).
- Regenerate with:

```bash
node tools/fetch-ui-icons.mjs
```

The script downloads each official SVG from jsDelivr
(`https://cdn.jsdelivr.net/npm/lucide-static@1.96.0/icons/<name>.svg`) and writes the inner
markup into the `SHAPES` map plus the license file. `icon(name, size)` returns the same trusted
`<svg class="ui-icon ui-icon-<key>">` wrapper as before, so all CSS selectors and callers in
`src/main.ts` keep working. Stroke width is Lucide's default `2`.

The inline icon markup in `openstreetmap/index.html` was updated to the same Lucide paths so the
pre-JavaScript fallback matches what `installIcons()` renders.

| UI key | Lucide icon | UI key | Lucide icon |
|---|---|---|---|
| `search` | `search` | `pin` | `map-pin` |
| `navigation` | `navigation` | `walk` | `footprints` |
| `helicopter` | `helicopter` | `jet` | `plane` |
| `bike` | `motorbike` | `tuktuk` | `car-taxi-front` |
| `car` | `car` | `traffic` | `traffic-cone` |
| `layers` | `layers` | `palette` | `palette` |
| `pixel` | `grid-2x2` | `sparkles` | `sparkles` |
| `rain` | `cloud-rain` | `sound` | `volume-2` |
| `globe` | `globe` | `camera` | `camera` |
| `download` | `download` | `fullscreen` | `maximize` |
| `info` | `info` | `close` | `x` |
| `play` | `play` | `pause` | `pause` |
| `plus` | `plus` | `minus` | `minus` |
| `rotateLeft` | `rotate-ccw` | `rotateRight` | `rotate-cw` |
| `topView` | `view` | `reset` | `crosshair` |
| `restart` | `refresh-ccw` | `arrowUp` | `arrow-up` |
| `arrowDown` | `arrow-down` | `arrowLeft` | `arrow-left` |
| `arrowRight` | `arrow-right` | `sun` | `sun` |
| `cloud` | `cloud` | `snow` | `snowflake` |
| `wind` | `wind` | `settings` | `settings` |
| `map` | `map` | `go` | `send` |
| `check` | `check` | `loader` | `loader-circle` |
| `square` | `square` | `trash` | `trash-2` |
| `target` | `target` | `building` | `building-2` |

The Mahakali emblem (`public/assets/icons/mahakali-emblem/`) is the project's own brand logo and
is unchanged.
