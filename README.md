# Tiny Map

**Vẽ một khu trên bản đồ → dựng thành mô hình thành phố 3D low‑poly** ngay trong trình duyệt, từ dữ liệu mở OpenStreetMap. Có chu kỳ ngày/đêm theo vị trí mặt trời thật, cửa sổ sáng đèn về đêm, xe cộ và tàu điện chạy, lớp giao thông, thời tiết thực tế, chế độ pixel và xuất file `.glb`.

> **Hai phiên bản (từ v0.0.5):**
> - [`/`](https://danny-exnodes.github.io/3d-map/): **Google 3D**, gồm mô hình Photorealistic 3D Tiles, bản đồ và giao thông Google, địa chỉ Google. Cần API key Google Maps Platform của bạn (Map Tiles API, Maps JavaScript API, Geocoding API). Key chỉ lưu trong trình duyệt.
> - [`/openstreetmap/`](https://danny-exnodes.github.io/3d-map/openstreetmap/): **bản dựng từ dữ liệu mở** (OSM, Overture, Google Open Buildings 2.5D), không cần key. Mọi tính năng bên dưới thuộc bản này.

*Draw a rectangle on a map and get a stylised 3D diorama of that neighbourhood, built client-side from OpenStreetMap data.*

| Chọn vùng | Ban ngày | Ban đêm |
| --- | --- | --- |
| ![map](docs/map.png) | ![day](docs/day.png) | ![night](docs/night.png) |

## Tính năng

**Chọn vùng**
- Mở app sẽ tự lấy vị trí hiện tại. Không lấy được thì về mặc định Én Nam – 101 Châu Thị Hoá (TP.HCM). Nút 📍 để lấy lại vị trí.
- Tìm địa điểm (Nominatim), kéo chuột vẽ hình chữ nhật, hoặc chọn nhanh 800 m quanh tâm bản đồ. Vùng được lưu vào URL (`#bbox=…`) để chia sẻ.

**Dữ liệu** (xem [Nguồn dữ liệu](#nguồn-dữ-liệu))
- Footprint nhà gộp từ **OpenStreetMap** và **Overture Maps** (Google/Microsoft ML buildings). Ở nhiều khu của VN, Overture có nhiều nhà hơn OSM hàng chục lần.
- **Chiều cao** ưu tiên theo thứ tự: tag OSM > **Google Open Buildings 2.5D** (trung vị trong footprint) > số tầng Overture > ước lượng theo hình dạng footprint.
- Mỗi nhà ghi lại nguồn của footprint và chiều cao. Nút 📏 tô màu nhà theo nguồn chiều cao.
- Ngoài nhà còn có đường theo cấp & số làn, cầu vượt, đường sắt trên cao, sông hồ, công viên, cây, địa điểm nổi bật.

**Dựng 3D** (Three.js, chạy trong Web Worker)
- Mái dốc, mái chóp, mái chùa hai tầng và mái vòm được đặt theo hình chữ nhật bao nhỏ nhất của footprint. Nhà xưởng có mái tôn thấp. Đọc được `building:part`, `roof:*`, `building:colour/material` (Simple 3D Buildings).
- Kiến trúc mẫu Việt Nam:
  - nhà ống/shophouse có ban công ở mặt tiền giáp đường, tum thang và bồn nước inox trên sân thượng;
  - chung cư/cao ốc có khối đế và tháp lùi vào;
  - mặt kính, gạch, kim loại thể hiện bằng shader.
- Cửa sổ sinh bằng shader (không cần texture). Có vỉa hè, vạch kẻ đường, trụ cầu, hàng cây ven đường, đèn đường.
- **Bấm vào một nhà** để xem tên, loại, số tầng, chiều cao, nguồn dữ liệu, kèm link sửa hoặc vẽ thêm trên OpenStreetMap.

**Hiển thị**
- Ba chế độ xem **Có màu / Đơn sắc / Siêu thực**. Lựa chọn được ghi nhớ, đặt được qua URL `?style=mono|real`.
  - Đơn sắc theo phong cách mô hình kiến trúc, đèn đêm vẫn giữ màu ấm.
  - **Siêu thực** (#19) dùng vật liệu PBR sinh hoàn toàn bằng shader, không tải texture nên chạy được offline:
    - mặt tiền: vữa loang, vệt mưa, gờ sàn, cửa sổ có khung và bậu, kính phản chiếu trời, cục lạnh, cửa cuốn và bảng hiệu tầng trệt, tường kính, gạch, ốp kim loại;
    - mái: mái bằng bê tông có vết ố, mái tôn sóng có gỉ, mái ngói;
    - mặt đất: đường nhựa có vá và ướt khi mưa, vỉa hè lát gạch, cỏ;
    - sông hồ có sóng động và phản chiếu bầu trời;
    - tán cây nhiều khối;
    - bầu trời khí quyển có mây, chiếu sáng môi trường, ambient occlusion (tự tắt khi máy yếu), bóng mềm.
- Chế độ pixel.
- Thanh thời gian 24h + chọn ngày. Mặt trời đặt đúng vị trí thiên văn theo toạ độ. Ban đêm có ánh trăng, cửa sổ và đèn xe sáng, bloom.
- **Giao thông (mô phỏng)**: xe máy, ô tô, xe buýt chạy theo làn bên phải, mật độ đổi theo giờ cao điểm. Lớp 🚦 tô màu tốc độ. Có tàu chạy trên ray.
- **Thời tiết thực** từ Open‑Meteo: nhiệt độ, mây, mưa.

**Hiệu năng**
- Dữ liệu tải và mô hình dựng trong Web Worker, main thread không bị đơ.
- Bộ nhớ đệm IndexedDB (OSM 7 ngày, Overture 30 ngày, thời tiết 15 phút).
- Tiến độ hiện theo số byte tải thật. Có nút huỷ.
- Bóng đổ chỉ render lại khi cần. Pixel ratio tự hạ khi FPS thấp. Chi tiết nhỏ chỉ hiện khi zoom gần (LOD).
- Benchmark tự động trong CI.

**Mới trong v0.0.5**
- Không còn nhà chồng lên nhau: footprint được xếp theo độ tin cậy (OSM, rồi Overture, rồi nhà suy ra). Nhà nào phần lớn bị đè thì thu nhỏ hoặc bỏ.
- Bó vỉa nổi ở hai mép đường. Mặt nước xanh hơn (Siêu thực). Xe vào hoặc ra ở nút giao và mép mô hình, không tự hiện giữa đường.
- Chọn vùng: kéo góc thì các góc khác chạy theo, kéo bên trong vùng để dời vùng.
- Ghim vị trí hiện tại có hiệu ứng trên bản 3D. Thẻ toà nhà gọn hơn, địa chỉ mở thẳng Google Maps.
- Bản Google 3D ở trang gốc. Bản này chuyển sang `/openstreetmap/`.

**Mới trong v0.0.4**
- Bấm vào toà nhà hiện địa chỉ (thẻ OSM, nếu không có thì tra ngược Nominatim, có cache).
- Tường và mái có vết bẩn, vệt mưa, AO chân tường, bớt "nhựa".
- Xe có kính, lốp; xe máy có người lái đội mũ; người đi bộ có tay chân màu da.
- Space view chuyển cảnh liền mạch: globe dựng sẵn, bắt đầu đúng góc camera 3D, mô hình hoà dần vào ảnh vệ tinh Sentinel-2.
- 🚦 Lấy giao thông thực từ Google (Routes API, key của bạn, chỉ lưu trong trình duyệt).

**Mới trong v0.0.3**
- **Giao diện:**
  - desktop chia đôi Bản đồ | 3D, thanh chia kéo được (#23);
  - điện thoại có thanh tab, nút to, thẻ thông tin thu gọn;
  - vẽ vùng bằng Shift+kéo hoặc chạm; kéo góc để đổi kích thước, kéo tâm để di chuyển.
- **🌍 Space view (#24):** bay lên vũ trụ, xoay trái đất, rồi rơi về đúng vị trí cũ.
- **Hiệu năng (#22):**
  - nhà phổ thông dùng chung 4 hình mẫu (instancing), chỉ công trình công cộng, tôn giáo và toà lớn dựng chính xác;
  - bộ nhớ hình học khối nhà giảm khoảng 83%;
  - kéo thanh thời gian không còn giật/chớp.
- **Ban đêm (#25):** cửa sổ sáng theo giờ, có vũng sáng đèn đường (cả trong hẻm).
- **Cầu và hầm (#25):** cầu vượt có thành cầu và xà trụ; hầm chui có dốc, tường chắn, cửa hầm.
- **Giao thông (#26):**
  - có xe máy (~76%), ô tô, buýt, xe tải, xe đạp và người đi bộ;
  - mật độ theo cấp đường, giờ, và mức gần chợ/trường/bệnh viện; tốc độ theo tỉ lệ lưu lượng/năng lực;
  - lớp 🚦 tô theo mô hình này.

| Chia đôi màn hình | Space view | Điện thoại |
| --- | --- | --- |
| ![split](docs/split-view.jpg) | ![space](docs/space-view.jpg) | ![phone](docs/phone.jpg) |

| Đèn đường | Xe máy, người đi bộ | Hầm chui Kim Liên |
| --- | --- | --- |
| ![night](docs/night-lamps.jpg) | ![traffic](docs/traffic-motos.jpg) | ![tunnel](docs/tunnel.jpg) |

**Bản đồ offline theo phường** (#18)
- Nút 📥 trên bản đồ mở danh sách phường/xã của **TP.HCM** (167 đơn vị, 113 phường) và **Hà Nội** (130 đơn vị, 51 phường), theo địa giới sau sắp xếp 2025. Tìm không dấu cũng được (vd: `chanh hung`).
- Chọn phường để xem ranh giới, rồi bấm “Tải về máy”. Gói gồm:
  - nhà và đường Overture;
  - địa điểm OpenFreeMap;
  - bản đồ nền (tile, font, sprite);
  - lưới chiều cao.

  Một phường khoảng 30–40 MB.
- Khi mất mạng, app vẫn mở được (service worker): bản đồ nền hiện đầy đủ, dựng 3D được mọi khu trong phường đã tải. Dữ liệu offline được ghim, không bị xoá khi dọn bộ nhớ đệm. Phường dùng chung ô dữ liệu vẫn xoá riêng được.

**Xuất**: ảnh PNG, mô hình `.glb` (theo chế độ màu đang chọn).

**Demo offline**: thêm `?demo` vào URL để dựng thành phố sinh ngẫu nhiên.

| Ngã Tư Sở (OSM + Overture + Google 2.5D) | Nguồn chiều cao 📏 | Đơn sắc |
| --- | --- | --- |
| ![ngatuso](docs/ngatuso.png) | ![sources](docs/height-sources.png) | ![mono](docs/mono.png) |

| Có màu | Siêu thực | Siêu thực – cận cảnh |
| --- | --- | --- |
| ![before](docs/real-before.jpg) | ![after](docs/real-after.jpg) | ![street](docs/real-street.jpg) |

| Siêu thực – sông, cầu cạn | Siêu thực – ban đêm | |
| --- | --- | --- |
| ![river](docs/real-river.jpg) | ![night](docs/real-night.jpg) | |

| Én Nam – Q.8, TP.HCM | Thông tin toà nhà | Ban đêm |
| --- | --- | --- |
| ![ennam](docs/ennam.png) | ![info](docs/building-info.png) | ![night](docs/night.png) |

## Chạy thử

```bash
npm install
npm run dev        # http://localhost:5173 — có thêm /api/heights tính chiều cao cho mọi vùng ở VN
npm test           # unit test
npm run build      # bản tĩnh trong dist/
npm run bench      # benchmark (cần `npm run preview` đang chạy ở cổng 4173)
```

Yêu cầu Node 22.18+ (CLI chiều cao chạy thẳng file `.ts`) và trình duyệt hỗ trợ WebGL2.

## Nguồn dữ liệu

| Nguồn | Dùng cho | Cách truy cập | Giấy phép |
| --- | --- | --- | --- |
| [OpenStreetMap](https://www.openstreetmap.org/) qua Overture (mặc định) hoặc Overpass (tuỳ chọn) | nhà, đường, sông, cây… | PMTiles / Overpass, cache IndexedDB | ODbL |
| [Overture Maps](https://docs.overturemaps.org/guides/buildings) `buildings.pmtiles` | bù footprint | PMTiles (range request, CORS) | ODbL |
| [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/) | chiều cao nhà | GeoTIFF công khai, **không có CORS** → tiền xử lý | CC BY 4.0 |
| [OpenFreeMap](https://openfreemap.org/) | bản đồ nền, địa điểm | vector tiles (CORS) | ODbL (dữ liệu OSM) |
| [Overture divisions](https://docs.overturemaps.org/guides/divisions/) | ranh giới phường/xã | `tools/wards.mjs` → `public/wards/` | ODbL |
| [Google Map Tiles API](https://developers.google.com/maps/documentation/tile) (Photorealistic 3D Tiles, 2D, giao thông) + Geocoding | bản Google 3D | REST/JS API, key của người dùng | Google Maps Platform ToS |
| [EOX Sentinel-2 cloudless 2016](https://s2maps.eu) | ảnh vệ tinh gần (Space view) | WMTS | CC BY 4.0 |
| [Google Routes API](https://developers.google.com/maps/documentation/routes) | giao thông thực (tuỳ chọn) | REST, key của người dùng | Google Maps Platform ToS |
| [NASA GIBS](https://earthdata.nasa.gov/gibs) Blue Marble | ảnh trái đất (Space view) | WMTS (CORS) | public domain |
| [Open‑Meteo](https://open-meteo.com/) | thời tiết | trình duyệt | CC BY 4.0 |

### Lưới chiều cao Google 2.5D

GeoTIFF của Google không cho trình duyệt đọc trực tiếp vì không có CORS. Vì vậy chiều cao được trích sẵn thành lưới 2 m (`uint16`, đơn vị dm):

```bash
# Sinh lưới cho một vùng (chỉ phủ Việt Nam — chỉ mục tile ở tools/data/)
npm run heights -- --id hoankiem --name "Hồ Hoàn Kiếm" --bbox 21.024,105.848,21.034,105.858
```

File được ghi vào `public/heights/` và tự thêm vào `index.json`. Repo kèm sẵn lưới cho **Ngã Tư Sở** và **Én Nam**.

**Ô chiều cao z14 cho mọi phường TP.HCM và Hà Nội.** `npm run heights:tiles` sinh ~590 ô (lưới 2 m, theo lưới tile z14) vào `public/heights/z14/`. Dung lượng khoảng 100 MB nên không commit; CI sinh ô khi deploy và cache giữa các lần chạy. App tự ghép các ô cho vùng đã chọn, nên bản tĩnh trên GitHub Pages cũng có chiều cao thật và suy ra được nhà từ ảnh vệ tinh.

```bash
npm run heights:tiles -- --only 13046-7699,13046-7700   # vài ô để thử ở máy
npm run wards                                            # dựng lại public/wards/{hcm,hn}.json từ Overture divisions
```

Cách app tìm lưới chiều cao cho một vùng:
- `npm run dev`: endpoint `/api/heights` tính lưới cho vùng bất kỳ.
- Bản tĩnh: đặt `VITE_HEIGHTS_API=https://…/api/heights` trỏ tới một proxy cùng API (#4).
- Bản tĩnh: ghép từ ô z14 `heights/z14/` (khi vùng nằm trong các phường TP.HCM/Hà Nội).
- Không có lưới: dùng heuristic theo hình dạng footprint.

## Kiến trúc

```
src/
  main.ts                 # UI: chọn vùng → tải → dựng → điều khiển
  config.ts               # vị trí mặc định, vùng ví dụ
  services/location.ts    # vị trí hiện tại + fallback
  ui/MapView.ts           # bản đồ 2D MapLibre + vẽ hình chữ nhật
  data/loader.ts          # pipeline: OSM ∥ Overture ∥ chiều cao → ghép
  data/osm.ts             # Overpass (stream, rate limit) + parser
  data/overture.ts        # Overture PMTiles → footprint
  data/heights.ts         # lưới chiều cao Google 2.5D
  data/enrich.ts          # ghép footprint, gán chiều cao, thống kê nguồn
  data/buildings.ts       # tag → Building: kiến trúc mẫu, heuristic, kiểu mái
  data/cache.ts           # IndexedDB (TTL + LRU, ghim cho gói offline)
  data/offline.ts         # gói offline theo phường (#18)
  worker/                 # Web Worker: tải dữ liệu + dựng hình, truyền buffer
  scene/CityScene.ts      # renderer, camera, ánh sáng, bloom, chọn nhà, xuất GLB
  scene/buildings.ts      # tường + mái gộp 1 mesh, shader cửa sổ/vật liệu/chọn
  scene/roofs.ts          # OBB, mái dốc/chóp/vòm/chùa
  scene/details.ts        # ban công, tum thang, bồn nước (instanced, LOD)
  scene/colorMode.ts      # Có màu / Đơn sắc
  scene/realistic.ts      # Siêu thực: vật liệu PBR thủ tục, bầu trời, nước, cây
  scene/prototypes.ts     # nhà mẫu dùng chung (instancing)
  scene/trafficModel.ts   # mô hình lưu lượng, tỉ lệ phương tiện
  scene/nightLights.ts    # tỉ lệ cửa sổ sáng, vũng đèn đường
  ui/SpaceView.ts         # Space view (globe)
  scene/roads.ts …        # đường, cầu, ray; landscape.ts; traffic.ts; sun.ts
tools/
  gob-heights.mjs         # CLI trích lưới chiều cao
  height-tiles.mjs        # ô chiều cao z14 cho các phường (CI)
  wards.mjs               # ranh giới phường/xã từ Overture divisions
public/sw.js              # service worker: chạy offline
  gob-index.mjs           # dựng chỉ mục GeoTIFF Google 2.5D từ URL (mặc định VN)
  overture-spike.mjs      # đo độ phủ Overture tại một điểm
bench/                    # benchmark + ngân sách hiệu năng cho CI
```

## Phiên bản

- [v0.0.7](docs/releases/v0.0.7.md) (2026-11-29): checkpoint tối ưu khởi động OSM, tải scene/globe theo nhu cầu và không chặn scene vì mô hình người.
- [v0.0.6](docs/releases/v0.0.6.md) (2026-11-29): checkpoint cục bộ Phase 2 cho dữ liệu Bhimdatta; chưa gắn tag hoặc deploy.
- [v0.0.5](docs/releases/v0.0.5.md) (2026-10-27): bản Google 3D ở `/`, bản OSM ở `/openstreetmap/`; hết nhà chồng lấn, bó vỉa, xe vào ở nút giao, chọn vùng, ghim vị trí.
- [v0.0.4](docs/releases/v0.0.4.md) (2026-10-27): địa chỉ toà nhà, vật liệu bớt nhựa, xe thật hơn, giao thông Google, Space view liền mạch.
- [v0.0.3](docs/releases/v0.0.3.md) (2026-10-27): hiệu năng (nhà mẫu), chia đôi màn hình, mobile, Space view, ánh sáng đêm, cầu/hầm, giao thông xe máy.
- [v0.0.2](docs/releases/v0.0.2.md) (2026-10-26): mật độ nhà thật, bỏ phụ thuộc Overpass, chế độ Siêu thực, bản đồ offline theo phường.
- [v0.0.1](docs/releases/v0.0.1.md) (2026-10-26): release note kiêm checkpoint (kiến trúc, quy trình, giới hạn, việc tiếp theo).

## Lộ trình

Kế hoạch và thảo luận nằm trong [issue #1](https://github.com/danny-exnodes/3d-map/issues/1). Backlog hiện tại:

- [ ] Proxy CORS để bản tĩnh lấy được chiều cao cho mọi vùng (#4)
- [ ] Lớp so sánh ảnh thực Google Photorealistic 3D Tiles (#6)
- [ ] Dữ liệu giao thông thực (#11)
- [ ] Chia tile + LOD cho vùng lớn, địa hình (DEM), straight skeleton cho mái phức tạp

## Dữ liệu & giấy phép

- Mã nguồn: [MIT](LICENSE).
- Dữ liệu bản đồ © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). Footprint bổ sung: [Overture Maps Foundation](https://overturemaps.org/) (ODbL). Chiều cao: [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/) (CC BY 4.0) — các file trong `public/heights/` là dữ liệu phái sinh, cùng giấy phép CC BY 4.0. Nền bản đồ © [CARTO](https://carto.com/attributions). Thời tiết: [Open‑Meteo](https://open-meteo.com/) (CC BY 4.0).
- App hiển thị ghi công đúng các nguồn đã dùng cho từng vùng.
- Hãy tôn trọng chính sách sử dụng của các dịch vụ công cộng: [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances), [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) (≤ 1 request/giây). Khi triển khai lượng truy cập lớn, nên tự host Overpass/Nominatim.

## Fixed Kanchanpur World — current implementation

**Places/UI update:** district search, destination pins, load-and-travel actions, streamed street/POI labels and SVG controls are implemented. Search from the header, select a result, then choose Travel here or View pin. Names follow available map data. **124 tests and production build pass.** See [place navigation and UI handoff](docs/PLACES-AND-UI.md).

The app now opens directly into a fixed Kanchanpur district world, starting in Bhimdatta. There is no player-facing draw/select/build step. Nearby 800 m sections load and unload as you travel, with a bounded 12-section stream cache and distance-managed graphics. Open the app root to enter automatically. **111 tests and the production build pass.** See [fixed-world implementation and limits](docs/FIXED-KANCHANPUR-WORLD.md) and [district boundary provenance](docs/KANCHANPUR-BOUNDARY.md). The plans below are historical unless superseded by this implementation.

## Bhimdatta and Far Western Nepal plan

### Goal and scope

Make the app support multiple regions and add a validated 3D preview for Bhimdatta (Mahendranagar), Kanchanpur. Keep the existing Vietnam examples, data, and tests as regression baselines. Treat coverage of all nine Sudurpashchim districts and offline municipality packages as a later phase, after the Bhimdatta workflow is proven.

### Planning corrections

- Do not delete Vietnam snapshots, height grids, ward data, screenshots, or raw test fixtures. Existing tests, demos, and README references use them.
- Do not replace existing test fixtures with a newly downloaded Bhimdatta snapshot. Add separate Nepal fixtures and tests, and keep tests reproducible without live network data.
- Discover and verify Google Open Buildings tile coverage for the selected Bhimdatta area before changing the tile index. `tools/gob-index.mjs` indexes URLs supplied to it; it does not discover Nepal tiles. Preserve source, date, coverage, and license metadata for any generated data.
- Do not hard-code UTM zone 44 into shared height code. The height extractor selects a zone from longitude already; use the same general path for Nepal.
- Do not use guessed floor counts, vehicle shares, traffic peaks, or building styles as “accuracy” fixes. Record these as assumptions until checked against local references or observations.
- Do not switch the current ward and height-tile tools to Kanchanpur by renaming IDs. They currently expect Vietnamese ward kinds and boundaries; verify Nepal's administrative data first.
- Review other Vietnam-specific behavior too, including building synthesis, geocoding, place labels, and preview sorting.

### Phases and acceptance checks

### Implementation sprint status — checked against local files, 2026-11-29

**Assigned sprint tasks:** [Muse Phase 1 / Copilot Phase 2 handoff](docs/SPRINT-ASSIGNMENTS.md). A Word copy is available as [Bhimdatta Sprint Assignments.docx](docs/Bhimdatta%20Sprint%20Assignments.docx). Codex owns Phase 0 and integration; Muse owns Phase 1; Copilot owns Phase 2. These are assignments, not confirmation that external agents have started. Each agent must save its own handoff document before integration.

| Phase | Owner | Status | Remaining work |
| --- | --- | --- | --- |
| 0 — Foundation | Codex | Implemented | Archive/checksums saved; profile interface and config aliases implemented; last validation: 60/60 tests and build passed. Git still has no committed baseline for branch isolation. |
| 1 — Bhimdatta preview | Muse | Partial | Snapshot and manifest entry exist. Still add `BHIMDATTA_REGION`, select it through `ACTIVE_REGION`, update example ordering, and confirm the preview visually. Current startup still uses `LEGACY_REGION`. |
| 2 — Data accuracy | Copilot | Implemented 2026-11-29 | Verified 2023 Google height coverage, added the Bhimdatta grid and pinned samples, and documented a qualitative footprint check. Municipal orthophoto access/license remains unverified; see the [Phase 2 handoff](docs/PHASE-2-DATA-PROVENANCE.md). |
| 3 — Visuals and traffic | Unassigned | Pending | Local building/landscape calibration and consumption of the profile's driving-side setting. |
| 4 — Regional offline support | Unassigned | Deferred | Verify administrative boundaries and design municipality packages after the Bhimdatta workflow is validated. |
| 5 — Integration and documentation | Codex integration owner | Pending | Add Bhimdatta regression coverage and provenance; validate combined changes and preview. Existing English test expectations are already fixed. |

Phase 1's snapshot contains 1,830 buildings and 236 roads; 1,827 building heights remain heuristic in that snapshot. A snapshot is evidence of a generated preview dataset, not validation of local building accuracy. Phase 2 findings for this checkout are recorded in [`docs/PHASE-2-DATA-PROVENANCE.md`](docs/PHASE-2-DATA-PROVENANCE.md).

**Phase 0 — Safe baseline and shared profile contract**

Inspect Git history, remotes, and working-tree state; preserve the current project before edits. Run and record the existing baseline checks. Agree on a small region-profile interface before parallel code changes: location, example bounds, labels/language, driving side, and optional visual or traffic settings.

**Baseline audit (2026-11-29):** dependencies were already installed, so no install or lockfile change was needed. The current `main` branch has no commits or remote configured, and all project files are untracked. No source files were changed during this audit. `npm run build` passes; Vite reports an existing `INEFFECTIVE_DYNAMIC_IMPORT` warning for `src/data/cache.ts`. `npm test` reports 58 passing and 2 failing tests (13 files): `tests/geo.test.ts` expects Vietnamese compass labels while the current code returns English, and `tests/overpass.test.ts` expects a Vietnamese timeout error while the current code returns an English error. Treat these as existing baseline failures and resolve their language expectation deliberately before using the suite as a green regression gate.

**Region profile contract v1 (implemented in `src/regions.ts`):**

```ts
interface RegionProfile {
  id: string; // stable slug, e.g. "bhimdatta"
  name: string;
  defaultLocation: { lat: number; lon: number; label: string };
  exampleBBox: BBox;
  defaultAreaHalfM?: number;
  labelLocale: string; // BCP 47 locale for place-name sorting/formatting, not UI translation
  drivingSide: 'left' | 'right';
}
```

Keep the app UI language English for now. Keep deployment-wide settings such as `APP_ROOT` outside the region profile. Do not add guessed traffic, building-height, or style numbers to this interface; add evidence-backed optional settings only when a feature needs them. The first implementation should keep existing profiles and add Bhimdatta, with shared profile/configuration call sites owned by one integrator.

**Phase 0 status — implemented:** `src/regions.ts` now exports the serializable, readonly `RegionProfile` contract and `LEGACY_REGION`. `src/config.ts` exports `ACTIVE_REGION` and derives the existing location, bounds, and area-size exports from it, preserving existing startup behavior. Driving side and label locale are contract fields; consumers still need to adopt them in later phases. Deployment settings remain outside the profile. The two stale test expectations now match the existing English UI/error behavior. Validation after implementation: **60/60 tests pass; production build (including TypeScript checking) passes**, with the existing cache dynamic-import warning.

Before edits, a source/data archive and SHA-256 manifest were saved outside the project at `../3d-map-checkpoints/20261129-015403/` (`phase-0-before.tar.gz`, `sha256.json`). Ignored dependencies/build output and the existing zip were excluded. Git still has no commits or remote; this backup preserves the baseline but does not enable branch/worktree isolation.

**Current collaboration ownership:**

| Contributor | Phase | Owned work and handoff |
| --- | --- | --- |
| Codex | 0 | Completed profile contract, config compatibility, baseline preservation, and English test expectations. Owns integration review. |
| Muse | 1 | Add an exported `BHIMDATTA_REGION` satisfying `RegionProfile` in `src/regions.ts`, verify its coordinates/bounds, select it through `ACTIVE_REGION` in `src/config.ts`, and add the preview snapshot with provenance. Own snapshot assets/manifests and preview ordering in `src/main.ts`. Preserve `LEGACY_REGION`. |
| Copilot | 2 | Investigate Nepal height catalogue/footprint coverage, data quality and licenses; own `tools/gob-index.mjs`, `tools/lib/gob.mjs`, Nepal files in `tools/data/` and `public/heights/`, and a separate pinned Nepal fixture. Do not edit Muse's region/config/snapshot files. Agree on the exact bbox and dataset ID with Muse before generating final assets. |

Muse and Copilot may investigate in parallel. Final height extraction and the height-enriched snapshot depend on the same verified bbox: Muse supplies bounds first, Copilot supplies verified height assets second, and Muse then generates the enriched snapshot. Add a separate data-provenance document for Phase 2 so both agents do not edit README concurrently. Each contributor should report changed files and validation results before integration.

**Accept when:** the current state is preserved, baseline results are recorded, and all contributors use the same profile contract.

**Phase 1 — Bhimdatta preview**

Choose and verify a specific bazaar-area bounding box from a map. Add Bhimdatta as a profile/example while retaining Vietnam examples. Generate a preview snapshot and record its source, date, bounds, and generation method.

**Accept when:** the Bhimdatta preview loads and existing Vietnam examples still work.

**Snapshot delivery (2026-11-29): complete; Phase 1 remains partial as recorded in the sprint table above.** Baseline recorded before the change: typecheck clean, 60/60 tests passed, production build clean. Snapshot `bhimdatta` was generated with `npx tsx tools/snapshot.ts --id bhimdatta --bbox 28.9604,80.1739,28.9676,80.1821` from OSM + Overture data (the loader's default path, no Overpass). Bounds: Mahendranagar bazaar area, about 800 × 800 m centred on 28.9640, 80.1780; the town centre point was verified against Nominatim's Bhimdatta, Kanchanpur result (28.9666, 80.1785). Result: 1,830 buildings, 236 roads, 8 areas, 0 trees. Heights: 3 from OSM tags and 1,827 heuristic estimates — no Google Open Buildings or Overture heights were present in this snapshot. Phase 2 later verified Google Open Buildings coverage for the same bbox; the existing snapshot remains unmodified pending the profile and preview integration. The snapshot is registered in `public/snapshots/index.json` (created 2026-11-28 UTC) and appears in the preview build's area list; the Vietnam snapshots `ennam` and `ngatuso` are unchanged. After the change: typecheck clean, 60/60 tests passed, preview build (VITE_PREVIEW=1) succeeds and bundles all three snapshots. The snapshot delivery did not modify shared source files. Phase 0 has since implemented the contract; Muse still needs to add and select the Bhimdatta profile.

**Phase 2 — Building data and accuracy check**

Compare footprints for selected blocks with suitable reference imagery. Check Google Open Buildings coverage and limitations for the exact area; treat its height estimates as estimates. Investigate whether the Bhimdatta municipal orthophoto is accessible and what its license permits. Record provenance and confidence so sourced values can be distinguished from inferred values.

**Accept when:** a documented sample comparison shows building coverage, height coverage, and the remaining uncertainties.

**Status (2026-11-29): implemented for the selected bazaar bbox.** The 2023 Google Open Buildings tile covers the bbox; the 2 m grid supplies a height sample for 1,368 of 1,827 heuristic footprints. A qualitative overlay of 12 footprints against Esri World Imagery was recorded. No municipal orthophoto/license was verified, and local height accuracy remains unvalidated. See [`docs/PHASE-2-DATA-PROVENANCE.md`](docs/PHASE-2-DATA-PROVENANCE.md).

**Phase 3 — Local visual profile and traffic**

**Jet update:** persistent throttle, bank-driven turns, pitch/rudder, airbrake, afterburner, level assist and low-speed stall behavior now use a fixed 120 Hz flight step. Nose-following chase camera and labeled controls are integrated. Full suite: 101 tests pass; production build passes. See [jet flight and controls](docs/JET-FLIGHT.md).

**Latest driving/performance update:** free car physics now replaces steering assist, with braking/reverse, grip, handbrake, footprint collisions and ordered checkpoints. Static graphics use nearby cells and release distant GPU buffers. Full validation: 94 tests pass; production build passes. Selected-area data and CPU geometry are still built upfront. See [driving and nearby-graphics handoff](docs/DRIVING-AND-GRAPHICS.md), which supersedes the older assisted-racing description below.

**Codex interaction update (2026-11-29):** visible helicopter and jet models with distinct movement and chase cameras, plus a car race along connected mapped roads, are implemented. Road racing includes throttle/brake, constrained lane steering with road-following assist, checkpoints and timer. Validation: 77 tests and production build pass; browser driving reached 164 m and two checkpoints on a 947 m course. This is an arcade implementation, not complete Tiny Warsaw feature parity. See [vehicle and exploration handoff](docs/EXPLORATION-HANDOFF.md) and [driving-side handoff](docs/PHASE-3-TRAFFIC-HANDOFF.md). Local visual/data accuracy and full vehicle physics remain open.

Tune building appearance, synthesis, landscape, and traffic as separate profile-based changes. Use Bhimdatta references for visual choices. Make left-side driving configurable and check vehicles travelling in both directions. Clearly label traffic as simulated unless real traffic data is connected.

**Accept when:** selected blocks have been visually compared with references and remaining mismatches are recorded; traffic direction and layout are checked in both directions.

**Phase 4 — Sudurpashchim coverage and offline support**

After the Bhimdatta workflow is stable, verify district and municipality boundaries and Overture administrative divisions. Design the Nepal picker and province-wide height tiling only after confirming data hierarchy and source coverage.

**Accept when:** boundary sources, administrative levels, and tile coverage are documented before bulk downloads or picker changes.

**Phase 5 — Regression checks and documentation**

Keep current Vietnam tests and fixtures. Add Bhimdatta tests using pinned local inputs; do not make the test suite depend on fresh external downloads. Document source attribution, licensing, generation steps, and known accuracy limits.

**Accept when:** baseline and Bhimdatta checks pass and data provenance and limitations are documented.

### Parallel work packages

Start parallel implementation only after Phase 0 defines the profile contract and preserves a baseline.

1. **Nepal data package:** discover and verify height-tile coverage; prepare Bhimdatta height assets, source metadata, and a pinned local data fixture. Keep work focused on data tools and generated Nepal assets.
2. **Buildings and landscape package:** compare sample blocks with references; tune building classification, synthesis, roof/landscape appearance, and confidence display under the agreed profile contract.
3. **Traffic package:** make drive side and traffic assumptions profile-based; tune only with evidence and visually check both directions.
4. **Regional and offline research package:** verify Nepal labels, municipal boundaries, and offline package requirements. Defer implementation until the hierarchy and source coverage are confirmed.
5. **Integration and QA owner:** own shared profile/configuration files, combine changes, preserve Vietnam regressions, run checks, and review the final preview.

Avoid concurrent edits to shared files such as `src/config.ts`, `src/data/types.ts`, and `src/main.ts`; route those through the integration owner. Keep Nepal data generation separate from visual tuning so data-source changes and appearance changes can be reviewed independently.

### Helicopter airport flight

Helicopter starts grounded on the mapped Mahendranagar Airport runway after the local section loads. Circular cyclic/WASD tilt, Q/E yaw, and Up/Down collective provide assisted inertial flight. Hard landings/building impacts show a crash dialog with airport restart. Details and controls: [docs/HELICOPTER-CONTROLS.md](docs/HELICOPTER-CONTROLS.md); mapped source: [docs/AIRPORT-SPAWN.md](docs/AIRPORT-SPAWN.md).
