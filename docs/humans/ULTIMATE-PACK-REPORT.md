# Human Character Pack — Asset Pick Report

Picked and downloaded 29 Nov 2026. Facts only; everything below was measured or fetched in this session.

## The pick

**Quaternius — Ultimate Animated Character Pack characters, as ready-made GLB files from Quaternius's own Poly Pizza uploads.**

9 GLB characters sit in `poly-pizza/` (10.6 MB total). Six of them share one identical rig and one identical 24-clip animation set, so one AnimationMixer setup drives the whole cast:

| File | Size | Bones | Triangles | Native height | Clips |
|---|---|---|---|---|---|
| CasualCharacter.glb | 1.36 MB | 62 | 5,776 | 1.858 m | 24 |
| BusinessMan.glb | 1.46 MB | 62 | 6,634 | 1.857 m | 24 |
| HoodieCharacter.glb | 1.39 MB | 62 | 6,206 | 1.870 m | 24 |
| Farmer.glb | 1.31 MB | 62 | 5,476 | 1.856 m | 24 |
| Worker.glb | 1.28 MB | 62 | 5,240 | 1.866 m | 24 |
| Adventurer.glb | 1.85 MB | 62 | 10,198 | 1.857 m | 24 |
| Anne.glb | 0.66 MB | 58 | 12,368 | 1.734 m | 14 |
| WomanCasual.glb | 0.56 MB | 31 | 2,776 | 4.655 m ⚠ scale | 11 |
| WomanInDress.glb | 0.46 MB | 31 | 1,786 | 4.687 m ⚠ scale | 11 |

All 9 are self-contained GLBs (embedded buffers). The six main characters use vertex-colour materials — **zero texture images**. Anne has 1 embedded image.

### The shared 24 clips (main six, prefix `CharacterArmature|`)
Death 1.04s · Gun_Shoot 0.58s · HitRecieve 0.54s · HitRecieve_2 0.54s · **Idle 1.67s** · Idle_Gun 1.67s · Idle_Gun_Pointing 1.67s · Idle_Gun_Shoot 0.67s · Idle_Neutral 1.67s · Idle_Sword 1.67s · Interact 1.25s · Kick_Left 0.92s · Kick_Right 0.92s · Punch_Left 0.83s · Punch_Right 0.83s · Roll 1.33s · **Run 0.79s** · Run_Back 0.83s · Run_Left 0.79s · Run_Right 0.79s · Run_Shoot 0.83s · Sword_Slash 1.00s · **Walk 1.33s** · Wave 1.67s

Idle, Walk and Run are embedded in every file — no separate animation file and no retargeting needed for the main cast. Skeleton root chain: Root → Body → Hips → Abdomen → Torso → Chest → Neck → Head, 62 joints including fingers.

Native height ≈ 1.86 m, so scale ≈ **0.94** gives a 1.75 m player; heights 1.55–1.9 m are a 0.83–1.02 scale range. (Measured width 1.675 m is the bind-pose arm span, not body width.)

## Licence — verified from official pages

- Pack page, quaternius.com (`https://quaternius.com/packs/ultimatedanimatedcharacter.html`): "50+ different animated characters, with many animations! All in FBX, OBJ and Blend formats, **free to use in personal and commercial projects**."
- The author's own OpenGameArt upload of this pack (`https://opengameart.org/content/animated-characters-pack`, Author: quaternius): "**License(s): CC0**".
- Each Poly Pizza model page (Quaternius's own profile, e.g. `https://poly.pizza/m/kZ3DmIoGip`): "**FBX/GLTF format • Public Domain (CC0)**", licence field "CC0 1.0".
- Quaternius's newer packs still state CC0 on quaternius.com, e.g. Universal Base Characters: "**Free to use in personal, educational and commercial projects. (CC0 License)**" with ".FBX and .glTF formats".

⚠ **One nuance to know:** quaternius.com also now publishes a general "Quaternius Asset License (QAL) v1.0" (updated 8/28/2026) for the site's downloads, which allows use in personal/educational/commercial products but forbids redistributing the assets *as assets*. These character files were released and are labelled CC0 on their own pages (above), and CC0 permits redistribution; but if the parent wants zero ambiguity, the CC0-labelled Poly Pizza/OGA copies downloaded here are the ones to ship, and the QAL page should not be cited as this pack's licence.

## What failed, and why (in order tried)

1. **Google Drive (the pack's official download on quaternius.com)** — the folder (ID `1sNi1AfenfPRrvRt5yfaj5QMMd6KKcUJ5`) is listable and DOES contain a `glTF` subfolder with all 52 characters as `.gltf`, but every file download returns **"Google Drive — Quota exceeded"** ("Too many users have viewed or downloaded this file recently"), on both the `uc?export=download` and `usercontent` endpoints. Retry after ~24 h is Google's own advice. The 52 names are recorded in this session's work; standouts for a town cast: Casual_Male/Female, Casual2/3, Suit_Male/Female, Worker_Male/Female, Doctor (young/old), Chef, Kimono, OldClassy.
2. **itch.io (Universal Base Characters + Universal Animation Library)** — the modern route (6 rigged base bodies, glTF, CC0 stated on quaternius.com) is gated behind itch's name-your-price purchase form, which **requires an email address** for anonymous checkout. No email was given, so this route was not used. If Deep wants the newer, more realistic Universal Base Characters later, someone must complete that $0 checkout in a browser once.
3. **OpenGameArt zip** — downloaded fine (48,430,012 bytes, SHA-256 `0295062cbc72da52ee804f39ac38694901a40458011f9b2638fc7ef13ed509da`, kept as `uac-oga.zip`, unpacked to `uac-oga/`, 219 MB). It is the Nov 2019 version: 52 characters × Blend + FBX + OBJ/MTL + 1 preview PNG. **No glTF inside** — usable only after a Blender conversion, so it is a source archive, not the web-ready pick.

## Catches for whoever wires this in

- **Clip names carry the prefix** `CharacterArmature|` — strip it or match with it in the mixer code.
- **Anne.glb is a different export**: 58 bones, and its clip names are mangled triple-prefixes (e.g. `CharacterArmature|CharacterArmature|CharacterArmature|Idle|CharacterArmature|Idle`). It has clean Idle 1s / Walk 1s / Run 0.71s clips underneath, but rename clips on load or skip Anne.
- **WomanCasual / WomanInDress are from the older Animated Women family**: different rig (`HumanArmature`, 31 bones, clips `Female_Idle` 4.17s / `Female_Walk` 1.04s / `Female_Run` 0.88s + 8 more), and they are exported at ~2.66× scale — measured 4.66 m tall, so they need scale ≈ 0.376 to stand 1.75 m. Their animations do NOT interchange with the 62-bone cast.
- Gun/sword clips exist in the main set; harmless to ignore.
- Style note: these are stylised low-poly humans with real proportions (~7.5 heads), smooth skinned deformation and finger bones — a large step up from box-built figures, but not photoreal. No free CC0 photoreal rigged human pack was found; photoreal would need a different (paid or scan-based) source.

## Files delivered (~/workspace/human-pack/)

- `poly-pizza/` — the 9 GLBs above (the actual pick), 10.6 MB total.
- `uac-oga.zip` + `uac-oga/` — the full 52-character pack in Blend/FBX/OBJ (CC0, author's OGA upload), as source/conversion fallback.
- `parse-glb.js` — the Node parser used for every measurement in this report (bones, clips, durations, triangles, true height from position data). Re-run: `node parse-glb.js poly-pizza/*.glb`.
- `REPORT.md` — this file.
