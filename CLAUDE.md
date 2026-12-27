# Tiny Map: guidance for agents

Before doing anything, read the **latest checkpoint** in `docs/releases/` and then check the [Roadmap issue](https://github.com/danny-exnodes/3d-map/issues/1) on GitHub for the current status.

Summary:
- Web app built with Vite + TypeScript + Three.js + MapLibre, fully client-side. The UI is Nepali/English.
- There are two entries: `index.html` is the Google 3D version (`src/google/`, needs the user's own key), `openstreetmap/index.html` is the OSM build (`src/main.ts`). Assets in `public/` are resolved through `APP_ROOT`.
- Workflow: each piece of work is an issue with a PO proposal and a TechLead analysis. Only write code once both agree (label `status: ready`).
- The default branch is `master`. Work on `feature/*` or `fix/*`, open a PR, wait for green CI, then merge. Merging into `master` deploys GitHub Pages automatically.
- Before pushing: `npm run typecheck && npm test && npm run build`. For performance changes, also run `npm run bench`.
- The cloud sandbox cannot reach Overpass (the default path no longer needs it); when testing the Overpass path, mock it with Playwright.
- Performance: read [`docs/plans/PERFORMANCE-PLAN.md`](docs/plans/PERFORMANCE-PLAN.md) before doing any performance work; follow the phases in order, measure before/after (`npm run bench` + `bench/world.cjs`), keep the guardrails in §6 and update the measurement table.
- When a round of work finishes, write a new checkpoint `docs/releases/vX.Y.Z.md` following the structure of the previous one.
