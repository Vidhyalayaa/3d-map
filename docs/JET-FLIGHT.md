# Improved jet flight — 2026-11-29

## Flight model

Jet simulation now uses a fixed 120 Hz step with persistent throttle, thrust and drag, coordinated bank-driven turns, rudder, climb/dive energy exchange and gradual low-speed loss of lift. Releasing the bank control eases the wings toward level rather than snapping the aircraft heading. Afterburner adds thrust; airbrake adds drag. Holding level assist eases pitch and bank to neutral. These are arcade approximations, not an engineering flight simulator.

The chase camera follows nose direction in climbs/dives with smooth response and speed-dependent field of view. Exhaust responds to throttle/afterburner. Collision sampling checks intermediate positions to reduce high-speed wall tunnelling. The HUD shows speed, altitude, persistent throttle percentage, climb/descent rate, stall warning and approaching map limits.

## Controls

| Input | Action |
| --- | --- |
| W / S | Increase/decrease persistent throttle |
| A / D or Left / Right | Bank left/right; bank generates the turn |
| Up / Down | Nose up/down |
| Q / E | Left/right rudder |
| Space | Airbrake |
| Shift | Afterburner |
| Hold R | Level flight assist |
| Escape | Exit and restore orbit view |
| Restart | Reset position, speed, attitude and throttle |

Labeled pointer buttons provide the same inputs. Pitch is an attitude control: a climb can continue after the pitch key is released; use opposite pitch or hold R to level. Rudder no longer translates the jet vertically.

## Verification

- 101/101 tests pass across 20 files; production build and TypeScript checking pass.
- Focused flight tests cover 30/60/120 FPS equivalence, bank-before-turn response, persistent throttle, climb/dive energy, speedbrake, gradual stall and recovery, and level assist.
- Browser observed heading change from north to 337 degrees with left bank, and north to 24 degrees with right bank; pitch produced a positive 12.9 m/s climb; level assist reduced climb toward neutral. Throttle increased from 55% to 81% and persisted after release.

Remaining limits: finite selected map area and altitude boundary, no landing gear/runway takeoff model, no full aircraft aerodynamics or cockpit simulation. Leaving the supported area or colliding stops flight; Restart recovers it. Helicopter and car behavior are preserved.

Implementation: `src/scene/playerMotion.ts`, `src/scene/explore.ts`, controls in `src/main.ts`/`openstreetmap/index.html`, and `tests/jetFlight.test.ts`.
