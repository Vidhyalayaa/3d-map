# Tiny Map: hướng dẫn cho agent

**Đọc [`README.md`](README.md) trước.** Đó là hướng dẫn chính duy nhất (master guide): cách chạy, quy trình, quy tắc, sơ đồ code và mục lục toàn bộ tài liệu. Mọi tài liệu khác nằm trong [`docs/`](docs/). File này chỉ ở thư mục gốc vì Claude Code tự đọc nó từ đây.

Tóm tắt nhanh (chi tiết trong README, mục "Start here"):
- Đọc checkpoint mới nhất trong `docs/releases/` (hiện là [`docs/releases/v0.0.12.md`](docs/releases/v0.0.12.md)), rồi [issue #1 (Roadmap)](https://github.com/danny-exnodes/3d-map/issues/1).
- Làm trên `feature/*` hoặc `fix/*`, mở PR, chờ CI xanh rồi merge. Merge vào `main` sẽ tự deploy GitHub Pages.
- Trước khi push: `npm run typecheck && npm test && npm run build`. Với thay đổi về hiệu năng: đọc [`docs/PERFORMANCE-PLAN.md`](docs/PERFORMANCE-PLAN.md) trước, chạy thêm `npm run bench`.
- Tài liệu mới đặt trong `docs/` (tài liệu khu vực trong `docs/areas/`) và thêm một dòng vào mục lục trong README. Không thêm file Markdown ở thư mục gốc.
- Khi kết thúc một đợt việc, viết checkpoint mới `docs/releases/vX.Y.Z.md` theo đúng cấu trúc của bản trước.
