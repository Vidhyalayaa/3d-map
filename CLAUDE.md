# Tiny Map: guidance for agents

**Đọc [`README.md`](README.md) trước.** Đó là hướng dẫn chính duy nhất (master guide): cách chạy, quy trình, quy tắc, sơ đồ code và mục lục toàn bộ tài liệu. Mọi tài liệu khác nằm trong [`docs/`](docs/). File này chỉ ở thư mục gốc vì Claude Code tự đọc nó từ đây.

Tóm tắt nhanh (chi tiết trong README, mục "Start here"):
- Đọc checkpoint mới nhất trong `docs/releases/` (hiện là [`docs/releases/v0.0.12.md`](docs/releases/v0.0.12.md)), rồi [issue #1 (Roadmap)](https://github.com/danny-exnodes/3d-map/issues/1).
- Làm trên `feature/*` hoặc `fix/*`, mở PR, chờ CI xanh rồi merge. Merge vào `main` sẽ tự deploy GitHub Pages.
- Trước khi push: `npm run typecheck && npm test && npm run build`. Với thay đổi về hiệu năng: đọc [`docs/plans/PERFORMANCE-PLAN.md`](docs/plans/PERFORMANCE-PLAN.md) trước, chạy thêm `npm run bench`.
- Tài liệu mới đặt trong `docs/` (tài liệu khu vực trong `docs/areas/`) và thêm một dòng vào mục lục trong README. Không thêm file Markdown ở thư mục gốc.
- Khi kết thúc một đợt việc, viết checkpoint mới `docs/releases/vX.Y.Z.md` theo đúng cấu trúc của bản trước.

Before doing anything, read the **latest checkpoint** in `docs/releases/` and then check the [Roadmap issue](https://github.com/danny-exnodes/3d-map/issues/1) on GitHub for the current status.

Summary:
- Web app built with Vite + TypeScript + Three.js + MapLibre, fully client-side. The UI is Nepali/English.
- There are two entries: `index.html` is the Google 3D version (`src/google/`, needs the user's own key), `openstreetmap/index.html` is the OSM build (`src/main.ts`). Assets in `public/` are resolved through `APP_ROOT`.
- Workflow: each piece of work is an issue with a PO proposal and a TechLead analysis. Only write code once both agree (label `status: ready`).
- Work on `feature/*` or `fix/*`, open a PR, wait for green CI, then merge. Merging into `main` deploys GitHub Pages automatically.
- Before pushing: `npm run typecheck && npm test && npm run build`. For performance changes, also run `npm run bench`.
- The cloud sandbox cannot reach Overpass (the default path no longer needs it); when testing the Overpass path, mock it with Playwright.
- Performance: read [`docs/plans/PERFORMANCE-PLAN.md`](docs/plans/PERFORMANCE-PLAN.md) before doing any performance work; follow the phases in order, measure before/after (`npm run bench` + `bench/world.cjs`), keep the guardrails in §6 and update the measurement table.
- When a round of work finishes, write a new checkpoint `docs/releases/vX.Y.Z.md` following the structure of the previous one.
