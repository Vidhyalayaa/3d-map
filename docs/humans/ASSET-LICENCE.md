# Human character assets — source and licence

Updated 2026-11-29. The app now ships the Ultimate pack
(section 1). Earlier evaluations are recorded in section 2
so the trail is not lost.

## 1. Pack in use — Quaternius Ultimate Animated Character Pack

- **Pack:** Ultimate Animated Character Pack, by Quaternius
- **Pack page:** https://quaternius.com/packs/ultimatedanimatedcharacter.html
  ("50+ different animated characters... free to use in
  personal and commercial projects")
- **Files used:** ready-made GLBs from the author's own
  Poly Pizza uploads (e.g. https://poly.pizza/m/kZ3DmIoGip —
  each page: "FBX/GLTF format • Public Domain (CC0)",
  licence field "CC0 1.0"). The author's own OpenGameArt
  upload of this pack (opengameart.org/content/
  animated-characters-pack) likewise lists "License(s): CC0".
- **Licence: CC0 1.0 Universal (Public Domain Dedication)**
  https://creativecommons.org/publicdomain/zero/1.0/
  Free for personal, educational and commercial use; no
  attribution required. Full sourcing report, including
  what failed (Google Drive quota, itch email gate) and the
  QAL nuance on the author's site: ULTIMATE-PACK-REPORT.md
  in this folder. The CC0-labelled copies above are the
  ones shipped; the site's general QAL is NOT cited as
  this pack's licence.

### What ships in the app

`public/models/`: casual, businessman, hoodie, farmer,
worker, adventurer (.glb) — **8.6 MB total** (1.28–1.85 MB
each). Vertex-colour materials, no texture files.

- One shared 62-bone skeleton across all six; 24 embedded
  clips each; the app uses Idle (1.67 s), Walk (1.33 s),
  Run (0.79 s). Clip names carry a `CharacterArmature|`
  prefix, stripped on load.
- Triangles: worker 5,240 · farmer 5,476 · casual 5,776 ·
  hoodie 6,206 · businessman 6,634 · adventurer 10,198.
- Native height ~1.82–1.84 m (bind pose); the player
  (casual) is scaled **x0.96 -> 1.75 m**; ambient people
  span 1.60–1.90 m.
- Walk/Run playback rates are set from the clips' own
  measured stride (foot-bone swing 0.845 m / 1.33 s walk,
  0.968 m / 0.79 s run), not guessed.

Second wave — SHIPPED 2026-11-29 (same CC0 Quaternius
source): WomanCasual -> woman-casual.glb and WomanInDress
-> woman-dress.glb (older 31-bone family; clips are
Female_-prefixed and are normalised to Idle/Walk/Run at
load; their bind-pose height is measured like every other
model and scaled by createCharacterBody, so the ~0.376
factor is implicit, never hard-coded) and Anne ->
anne.glb (58 bones; clip names are triple-prefixed but
end in plain Idle/Walk/Run). All three went through the
same Meshopt + resample pipeline as the main six:
woman-casual 586,108 -> 274,828 B, woman-dress
481,600 -> 239,104 B, anne 686,936 -> 376,328 B. They are
in the ambient cast (park walker, street walker, plaza
idler) and in the Settings character picker. Source
copies live outside the project in the sourcing workspace.

## 2. Earlier packs — evaluated, not shipped

- **Quaternius RPG Characters (Nov 2020)** — CC0 verified
  in the pack's own License.txt. Six fantasy characters
  (rogue, monk, ranger, warrior, cleric, wizard) were wired
  in first (4.5 MB), then REPLACED by the Ultimate pack:
  the RPG cast reads as fantasy game characters, while the
  Ultimate cast wears everyday clothes (t-shirt, hoodie,
  suit, overalls, work vest) that belong in a Nepali town.
- **KayKit Adventurers 1.0** — CC0 verified in its
  LICENSE.txt. REJECTED on proportions: chibi (heads ~40%
  of height), against the project owner's stated bar.
  Never entered the project.

## Honest style note

The Ultimate characters are stylised low-poly humans with
real proportions (~7.5 heads tall), smooth skinned
deformation and finger bones — not photoreal people. No
free CC0 photoreal rigged human pack was found in this
evaluation; photoreal would need a paid or scan-based
source.
