# Bhimdatta sprint assignments

Assigned by the project owner on 2026-11-29. Assignments are recorded here; this document does not mean either external agent has started work.

Project: `/Users/apple/Desktop/01 - Work & Projects/Software Projects/3d-map`

## Shared rules and current state

Read README's Nepal plan and `src/regions.ts` before editing. Codex completed Phase 0: region contract/config aliases, backup and English test fixes. Last checks: 60/60 tests and production build passed. Git has no committed baseline; use the existing folder and respect file ownership. Do not reset, delete assets, install dependencies unnecessarily, push, or deploy. Preserve the Vietnam datasets/tests. Do not mark another agent's work complete. Record your own findings in the assigned handoff file rather than editing README or this assignment document concurrently.

Existing Bhimdatta snapshot bounds: south 28.9604, west 80.1739, north 28.9676, east 80.1821. It contains 1,830 buildings; 1,827 heights are heuristic. The data ID is `bhimdatta`. Use these bounds as the shared input; if references show they must change, document the proposed replacement first and coordinate before generating new assets.

## Muse — Phase 1: complete the preview

Implement the remaining Phase 1 work in the local project. A snapshot already exists: inspect and reuse it rather than downloading it again without reason.

Owned files: `src/regions.ts`, `src/config.ts`, preview ordering in `src/main.ts`, `public/snapshots/bhimdatta.json`, `public/snapshots/index.json`, and `docs/PHASE-1-HANDOFF.md`.

1. Add `BHIMDATTA_REGION` satisfying the existing readonly `RegionProfile`; preserve `LEGACY_REGION`. Use verified local coordinates, the shared bbox, English labels and left-side driving metadata. Select Bhimdatta with `ACTIVE_REGION`.
2. Make preview ordering prefer the active profile instead of hard-coding `ennam`. Preserve Vietnam choices.
3. Document snapshot provenance, generation command, bounds and source/height counts. Do not claim guessed heights are accurate. Do not regenerate the snapshot with new heights until Copilot supplies verified assets for the same bbox.
4. Run typecheck, tests and production build; check the preview in a browser, including Bhimdatta startup and legacy snapshot selection. Record any inability to perform browser checks explicitly.
5. Write `docs/PHASE-1-HANDOFF.md` with changed files, verified bounds, commands/results, screenshot evidence if available, remaining issues, and the bbox/data-ID handoff for Copilot.

Do not edit height tools, `public/heights/`, or Copilot's fixtures. Stop after Phase 1 and report results; do not start Phase 2/3. If local files are unavailable in Muse, report that limitation and provide a patch; do not claim the Mac files were changed.

Acceptance: startup/example uses Bhimdatta; snapshot is selectable; Vietnam examples still load; checks pass; provenance and browser result are recorded.

## Copilot — Phase 2: building data and accuracy

Implement Phase 2 against the local project and the shared bbox above. First inspect Muse's `docs/PHASE-1-HANDOFF.md` if present. Research can proceed in parallel; coordinate any bbox revision before final asset generation.

Owned files: `tools/gob-index.mjs`, `tools/lib/gob.mjs`, related height CLI code only as needed, Nepal-specific files under `tools/data/` and `public/heights/`, the height manifest, a separate Nepal fixture under `tests/fixtures/`, relevant new data tests, and `docs/PHASE-2-DATA-PROVENANCE.md`.

1. Discover actual Google Open Buildings Nepal tile URLs and prove intersection with this bbox. Renaming the Vietnam index does not discover coverage. Make catalogue selection configurable while preserving Vietnam support and longitude-based UTM selection.
2. If coverage is usable, generate a `bhimdatta` height grid and document epoch, resolution, source URLs, license, masking and generation command. Preserve building-presence masking. If unavailable, report evidence and a safe fallback rather than fabricate heights.
3. Compare sample-block footprints and heights with accessible, licensed reference data. Investigate the municipal orthophoto's availability, date, resolution and license. Distinguish verified measurements, raster estimates and heuristics; record sample selection, results and uncertainties. Do not claim dataset coverage alone proves accuracy.
4. Add a separate pinned Nepal fixture and meaningful offline data tests; preserve Vietnam baselines. Run relevant tests, full tests, typecheck and build after changes.
5. Write `docs/PHASE-2-DATA-PROVENANCE.md` with changed files, source evidence, validation results, coverage limits, exact bbox/ID, and instructions for Muse to regenerate the enriched snapshot.

Do not edit `src/regions.ts`, `src/config.ts`, `src/main.ts`, snapshot files, or visual/traffic styling. Stop after Phase 2 and report results. Inability to obtain data is a documented partial result, not completion of the accuracy acceptance gate.

Acceptance: coverage evidence and sample comparison documented; generated assets validated if obtainable; provenance and uncertainty explicit; tests/build pass; handoff tells Muse exactly which height asset to use.

## Codex — integration owner

Phase 0 implementation is complete. Review both handoffs, resolve shared-interface issues, check asset bbox consistency, and validate the combined preview before marking Phase 1/2 accepted. Phase 3–5 implementation remains unassigned. No external agent has been messaged automatically.
