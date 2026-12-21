# fix114 — Universal Fixes for RÖTUŞ (1-21.pdf) Issues & Recent-Change Audit

- **Timestamp:** 2026-12-16 23:25 (+03:00)
- **Session Summary:** Full audit of all 16 annotated issue screenshots in `C:\Users\Grandmaster\Desktop\RÖTUŞ` against `1-21.pdf`, plus audit of recent `fix109`–`fix113` changes. Fixed 9 universal root causes across font decoding, layer Z-order, watermark filtering, outer pastel background extraction, Story Mode paragraph/image grouping, rotated-block interaction, and clustering speed.

## User's Goal & Problems Solved
1. **P15 & P16 (`15.jpg` — garbled `'d'`/`'a'` spaces & 20–30s stall):** Type0 fonts with `<0000> <FFFF> <0000>` full-plane identity `/ToUnicode` + `/CIDToGIDMap` streams had CID `32` (space) overwritten with `gidToUni.get(32)` (`'d'`, `'a'`, `'U'`, `'Q'`) and allocated 65,536 Map entries per font.
2. **P10 & P13 (`10.jpg`, `13.jpg` — missing ribbons, icons, speech bubbles, girl's face):** Blocks extracted by `separateIllustratedTableBlocks` were sorted BELOW their parent `group`/`box` block by `orderBlockLayers`, so the parent's opaque white `p.erase` rectangle completely hid them.
3. **P02 (`2.jpg` — MEB logo torch & book missing):** `extractWatermarks`'s `smallTwin` checked stale `strokeRgb` on fill-only black paths (`g.stroke === false`) and treated pure opaque white (`lum >= 252`) as pale watermark, sucking the MEB emblem's center into `wmItemSet` behind the opaque header block.
4. **P03, P04, P06, P07, P09 (`3-4.jpg`, `6.jpg`, `7.jpg`, `9.jpg` — half-page/two-column giant merged blocks + white boxes on P06):** Large translucent decorative washes (`ca <= 0.65`) and tall pastel multi-question background zones (`h >= 48%` pageH) plus their diagonal dashed border strokes stayed in `bodyGfx` and glued entire pages/columns together; blocks sitting over `_outerFrame` painted opaque white cutouts.
5. **P18–P21 (`18.jpg` — shifted/overlapping Story text & stranded `"start."`):** `canMergeLines` merged consecutive paragraphs across large blank gaps (`14pt` vs `3pt` intra-line) and rejected hanging-indent continuation lines after `Name:` lead-ins.
6. **P11 (`11.jpg` — 90°-rotated text `THEME 1`):** Forced `maxW` on free rotated Story text wrapped edits onto 2 lines even after shrinking font; unrotated `blockHasPartAt` / `collides` made rotated vertical blocks near page margins hard to click/drag.
7. **P01 (`1.jpg` — Sam card empty blue frame in Düzenle) & P08 (`8.jpg` — deleting background deleted 13 photos + 11.7s analysis):** `planPieces` left hollow stroke-only photo frames detached on top of enclosed photos, left raster photos over non-white page backdrops in `base`, and `clusterAtoms` ran an unpruned $O(N^2)$ loop on 8,607 strokes.

## Files Modified
- `src/engines/pdf/cmap.js` — flag full `<0000> <FFFF> <0000>` identity range (`identityRange: true`) instead of allocating 65,536 Map entries.
- `src/engines/pdf/fonts.js` — populate only active CIDs on `identityRange`; map `gidToUni` through `_cidToGidBytes` (`cid -> gid`) and never overwrite space (`charCode 32`).
- `src/engines/pdf/interpreter.js` — fall back to `String.fromCharCode(code)` when `font.identityToUni` is set and code is absent from sparse `toUni`.
- `src/engines/text/irregularTable.js` — tag extracted overlay blocks with `_extractedOverlay: true`.
- `src/engines/segmentation/watermarks.js` — fix `smallTwin` / `sameSid` so opaque fill-only logo shapes never inherit stale `strokeRgb`; extract translucent washes (`ca <= 0.65`) and tall pastel multi-question/edge zones (with diagonal border strokes) in `extractOuterFrames`; keep `_extractedOverlay` blocks above tier 2 (`paintTier = 2.5`, never `behind`).
- `src/engines/segmentation/cluster.js` — exact Y-sweep-line pruning + precomputed `cores`/`bridges`/`headings` in `clusterAtoms` (P08 `11.7s -> 5.0s`).
- `src/ui/workspace/pageView.js` — set `tp = true` (`overOuterFrame`) for blocks overlapping behind-layer `_outerFrame` blocks so pastel waves show seamlessly through.
- `src/engines/story/storyHelpers.js` — add intra-group vertical gap consistency, `Name:` paragraph-break guard, and hanging-indent continuation support to `canMergeLines`.
- `src/engines/story/storyTextEntries.js` — set `maxW = 0` for free (`!enc`) rotated text so editing never forcibly wraps onto 2 lines.
- `src/model/blockOps.js` — add `unrotatePt` and `rotatedAABB` for `blockHasPartAt`, `topBlockAt`, and `collides`.
- `src/engines/story/storyPieces.js` — unite stroke-only picture frames (no live text) with enclosed photo/caption images; keep raster photos painted over non-white `>= 45%` page backdrops in the foreground pass (`over`).
- `tests/fix114RotusUniversalFixes.test.mjs` — 7 unit tests covering all above universal rules.

## Verification & Results
- **Unit tests:** `node --test tests/*.test.mjs` → **650 tests, 643 pass, 0 fail, 7 skipped**.
- **Line counts:** All modified files strictly under 700 lines (`pageView.js`: 699, all others ≤ 629).
- **`1-21.pdf` verification:**
  - P01: 8 card groups cleanly unite frame + photo + name.
  - P02: `0` logo fill paths in `wmItemSet` (was 8).
  - P03/P04/P06/P07/P09: cleanly segmented into 43 / 83 / 37 / 41 / 31 blocks (`0` giant text/group merges).
  - P08: `analyzePage` `11.7s -> 5.0s`; all 13 raster photos separated into foreground pass (`inBase=0, inFrames=13`).
  - P10 & P13: all extracted overlays sorted strictly above parent eraser blocks.
  - P15: `"I have it on Tuesday morning."` decoded cleanly (no `'d'`/`'a'` space corruption) and `1087ms -> 417ms`.
  - P18: exact 8 clean 2-line speaker paragraphs (`Alice`..`Paul`, `"start."` reunited with `Robin:`).

## Unavoidable / Source-PDF Findings (Explained to User)
- **P05 (`5.jpg`):** Source PDF literally has `0` text glyphs (`glyphs=0`, text converted to paths/images by publisher) → correctly routed to `safePatch(noText)`.
- **P14 (`14a.jpg`, `14b.jpg`):** Page 14 in `1-21.pdf` was already exported by an older PDF Flow build (`/PFP1..PFP56` Form XObjects already baked with opaque white rects over `Soru`/`Madde`/`Puan`/`Toplam` and `PFP54` already translated by `(29.6, 69.0)`). Original unexported PDF is needed if further export audit is desired.
- **P17 (`17.jpg`):** `57.6%` of glyphs use custom Private Use Area (`U+E000+`) font encoding with no `/ToUnicode` and no glyph names (`post` table empty), so `safePatch(brokenUnicode)` routing is intentional/expected (Turkish translations like `(Ülkeler...)` and `French` cannot be decoded without OCR).
- **P15/P16 speed note:** Page dimensions are `2535 × 1650 pt` (8.4× A4 area); removing 65,536-entry `/ToUnicode` bloat cut font/analysis overhead substantially, though rasterizing a 2535×1650 canvas still costs more than standard A4.
- **Recent fixes (`fix109`–`fix113`) audit:** No regressions introduced by `fix109`–`fix113`; the P10/P13 bug was a pre-existing Z-order conflict between `separateIllustratedTableBlocks` and `orderBlockLayers`, and P02/P03–P09/P15–P18 were pre-existing universal bugs.
