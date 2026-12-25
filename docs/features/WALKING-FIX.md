# Walking blank-view fix — 2026-11-29

## Confirmed cause

Walk used the first two coordinates of the first raw road. In the Bhimdatta snapshot these are longitude 80.172456 and 80.172118, both west of the model's west bound 80.1739. The camera therefore started outside the clipped/rendered model and could face empty sky.

## Changes

- `walkSpawn.ts` selects a clear, central point on rendered ground-level road paths, inside the model with an edge margin. It excludes bridges, tunnels and blocked footprint interiors. Fallback roads are clipped before use.
- Walk starts at eye height facing along the selected street, with a slight downward view. A crosshair and subtle movement bob provide first-person cues. Mouse-look is available by clicking the canvas; drag and arrow controls remain fallbacks. The timeline and orbit camera buttons are hidden while walking.
- Jet throttle and pitch now integrate once per frame; previously their double use of frame delta made controls weaker at higher frame rates.
- An unavailable road-race course restores orbit instead of leaving controls disabled in a low camera view.

## Verification

- Production build, including TypeScript checking, passed.
- Browser confirmed a street-level scene with buildings, trees, and road surface; holding forward visibly moved along the street, with no blue-only view.
- Added actual Bhimdatta snapshot regression, blocked-spawn checks and 30/60/120 FPS jet-control equivalence checks.
- Full-suite runs encountered timeouts in the existing `tests/synth.test.ts` coverage test under heavy machine load. Do not describe those runs as green.

Remaining: collision is basic, tree placement and building appearance are procedural, and chase-camera wall occlusion is still open. This fix addresses the reported walking blank-view problem.
