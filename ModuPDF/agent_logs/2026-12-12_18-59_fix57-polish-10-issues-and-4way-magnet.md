# 2026-12-12 18:59 — fix57: 10 Polish Fixes, "Tek Paragraf Yap", Pure 4-Way Mıknatıs & O(1) Cross-Page Overflow

## (a) Session Summary
- **Timestamp:** 2026-12-12 18:59 (local)
- **Agent:** Antigravity
- **Scope:** Universal PDF/geometry/UI fixes for all 10 issues captured in `docs/sorun_gorselleri/2026-12-12/`, new `"Tek paragraf yap"` action in Düzenle, pure 4-directional column-aware Mıknatıs refactor, and O(1) blank-page cross-page overflow confirmation.

## (b) User Goal & Problems Solved
1. **Görsel 1 (Spiral notebook black shadow layer):** Moving a card with an Illustrator/CorelDRAW layered drop shadow left a dark shadow block behind on the page.
2. **Görsel 2 (`Alt alta hizala` / `Yan yana hizala`):** A stray 3rd block in its own 1-item band stayed unaligned.
3. **Görsel 3 (`Boyut ve hizayı eşitle`):** Single-column stacked blocks (`nCols === 1`) averaged each 1-item row against itself, so sizes never changed.
4. **Görsel 4 (`Öncesi / Sonrası`):** Holding Before/After showed missing text AND leaked clipped-away phantom text.
5. **Görsel 5 (`Çöz` / Ungroup footer layer order):** A thin full-width horizontal divider rule at the end of `parts` cut across logo/pill siblings after ungrouping.
6. **Görsel 6 (`Düzenle` 4+ horizontal items):** `nonChoiceCnt >= 4` emitted only index `i` and continued, splitting 5 horizontal items into 2 stacked + 3 side-by-side.
7. **Görsel 7 (`C)` + Table column alignment):** A narrow hanging label (`C)`) beside row 0 of a non-cell symmetric grid forced row 0 into 3 columns while rows below had 2 columns.
8. **Görsel 8 (Merged `C)` + `D)` tables scrambled):** `mergeBlocks` did not record per-source-block identity, mixing rows of merged tables in Düzenle.
9. **Görsel 9 (Cover page phantom hidden template):** Earlier glyphs and graphics painted underneath a later solid opaque full-page rectangle leaked into blocks, live SVG glyphs, and Story Mode.
10. **Görsel 10 (`1 - Friendship` list merged + paragraph UX):** `1 - ` list markers were not recognized, `align === 'center' || compactBox` ran before `vGap` blank-gap detection, and users wanted a one-click `"Tek paragraf yap"` action in Düzenle.
11. **Mıknatıs & Sayfalar Arası Geçiş:** Convert Mıknatıs to pure 4-directional collision-chain push (no upward pull on move/resize/delete, no cross-column shifts), eliminate the 500-page `cascadeUp` RAM/layout bomb, and prompt confirmation before moving overflowing lower blocks onto a new blank page.

## (c) Root Causes Identified
- **Görsel 1:** `extractWatermarks` split translucent card drop shadows (`ca < 0.55`, 88+ blend steps under an opaque card/shading) into standalone `watermark` blocks.
- **Görsel 2 & 3:** `colAlign` / `rowAlign` treated any multi-band split with `some(len >= 2)` as a multi-band grid, skipping singleton bands; `buildEqualizeGridTargets` computed sizes per 1-item row when `nCols === 1`.
- **Görsel 4:** (1) `workspace.css` hid `.blocks` immediately on mousedown before async `canvas.orig` mounted and left `.page-glyphs` visible; (2) `CaptureCanvasFactory.create()/reset()` added every pdf.js scratch canvas to `CAP` even when `capture === false`, causing unclipped `bake()` leaks and group interference on `orig` renders.
- **Görsel 5:** `ungroupBlock` preserved raw `parts` order without placing thin overlapping divider rules behind logo/box/text siblings.
- **Görsel 6 & 7 & 8:** (6) `nonChoiceCnt >= 4` did not loop `i..k-1`; (7) hanging narrow label to the left of an aligned multi-row grid joined row 0; (8) `mergeBlocks` dropped source-block grouping (`_srcGroup`), and `sortSectionsByRowBand` lacked row-band → left-to-right ordering for manually merged blocks.
- **Görsel 9:** `Interpreter` only tracked per-stream `opIndex` (not global cross-Form paint order) and `atoms.js` / `storyConvert.js` / `dropClippedAway` did not drop glyphs/graphics wholly covered by a later opaque solid backdrop.
- **Görsel 10:** `lineListMarker` (`textModelTables.js`) and `hasSubList` (`storyTextEntries.js`) missed `^\s*(\d{1,2})\s*[-–—]\s+\S`; `textModel.js:381` returned `false` on `align === 'center' || compactBox` before checking `vGap > medianStep * 1.30`; `hasSentencePunct` required `>= 2` punctuated lines, missing single-sentence lowercase continuations.
- **Mıknatıs / Cross-Page:** `planMagnetMove` pulled followers up on `dy < 0` and pushed all columns on `dy > 0`; `Controller` / `editCommands` / `main.js` ran automatic `closeGap` and `cascadeUp`/`cascadeUpAll` across unprepared pages.

## (d) Exact Files Modified
- `src/engines/pdf/interpreter.js` — Added global monotonic `paintSeq` counter (`this._seq`) across all streams/Form XObjects + tracked `ExtGState` `hasSmask` and `nonNormalBm`.
- `src/engines/segmentation/atoms.js` — Added universal paint-order opaque occlusion pass (`occluders` from `bgItems` with `ca >= 0.99`, `!hasSmask`, `!nonNormalBm`, solid rect/axisBox or opaque non-mask image) marking occluded glyphs (`_occluded = true`, `invisible = true`) and dropping occluded `gfx` (`_occluded = true`).
- `src/engines/render/glyphGeom.js` — `dropClippedAway` also drops `g._occluded` glyphs from the live SVG glyph layer.
- `src/engines/story/storyConvert.js` — `buildStoryGfx` and `dedupShadowGlyphs` skip `_occluded` items/glyphs.
- `src/engines/segmentation/watermarks.js` — Added drop-shadow guard in `extractWatermarks`: translucent clusters >= 60% covered by a similarly sized later opaque card/shading stay in `gfx` instead of splitting into `watermark` blocks.
- `src/engines/render/glyphCapture.js` — Added `captureDepth` tracking (`beginCapture`/`endCapture`/`isCaptureActive`) so `CaptureCanvasFactory.create()/reset()` only add scratch canvases to `CAP` during active `capture === true` renders.
- `src/engines/render/pdfjs.js` — Added `enterRenderMode`/`leaveRenderMode` barrier preventing `capture === true` and `capture === false` renders from overlapping concurrently while preserving parallel rendering within the same mode.
- `src/ui/workspace/beforeAfter.js` & `src/styles/workspace.css` — Gate hiding `.blocks`, `.insert-layer`, and `.page-glyphs` behind `.page.has-orig` added only once `canvas.orig` mounts (optional-chained for headless test mocks).
- `src/model/blockOps.js` — `ungroupBlock` sorts thin divider rules behind overlapping siblings (marking overlapping thin rules `behind: true`) and clears `_srcGroup`; `mergeBlocks` stamps `_srcGroup` per source block.
- `src/model/alignOps.js` — Fixed `colAlign` and symmetric `rowAlign` to collapse stray singleton bands while preserving genuine multi-column/multi-row grids (`>= 2` bands each having `>= 2` items); fixed `buildEqualizeGridTargets` for `nCols === 1` stacks (including >18% size spreads) and orphan 1-item grid rows.
- `src/core/areaObjects.js` — `decomposeBlocks` assigns `_groupId` from `p._srcGroup || b.id` and marks `_fromMerge = true`; `objToPart` preserves `_srcGroup` across edits.
- `src/ui/modals/areaEditorObjects.js` — Copies `fromMerge` onto sections; `sortSectionsByRowBand` orders `fromMerge` groups row-band → left-to-right while keeping non-merged multi-column reading order intact.
- `src/ui/modals/areaEditor.js` — Fixed `nonChoiceCnt >= 4` loop (`m = i..k-1`; short single-line labels `<= 18` chars stay in 1 horizontal row, multi-line/long items stack cleanly vertically); separated hanging narrow labels (`<= 6` chars, `<= 36pt`) to the left of an aligned multi-row grid; wired `syncJoinParaBtn`.
- `src/engines/text/textModelTables.js` — Added `^\s*(\d{1,2})\s*[-–—]\s+\S` pattern to `lineListMarker`.
- `src/engines/story/storyTextEntries.js` — Updated `hasSubList` to match `1 - ` and added `hasBigGap` guard so boxed multi-paragraph Story blocks never collapse via `joinStyledLines`.
- `src/engines/text/textModel.js` — Checked `vGap > medianStep * 1.30` and centered post-list transition before `align === 'center' || compactBox`; added lowercase continuation check (`curLowerCont && !prevEnded`) for single-sentence multi-line paragraphs.
- `src/ui/modals/sectionEditor.js` — Added `joinAllParas(savedRange)` (merges selected or all paragraphs in the focused editor into one paragraph while preserving rich character styles and undo).
- `src/ui/modals/ae/aeContextMenu.js` & `src/ui/modals/ae/aeToolbar.js` — Exposed `"Tek paragraf yap"` in Düzenle text right-click menu and as a contextual toolbar button (`te-join-para`) visible when a box has `>= 2` paragraphs.
- `src/model/clamp.js` — Replaced `planMagnetMove` with pure 4-directional collision-chain domino push (column/row aware, zero upward pull, returns `hitBottom` + `overflowPlan` when downward push hits bottom limit); updated `applyMovePlan` for `{ dx, dy }` shifts; removed automatic `closeGap` upward pull on resize shrink.
- `src/core/magnetFlow.js` — Rewrote `cascadeDown` to O(1) single-page overflow inserting one fresh blank page right after `startPage` (never touching or parsing later pages).
- `src/core/controller.js`, `src/app/editCommands.js`, `src/main.js` — Removed automatic `closeGap` and `cascadeUp`/`cascadeUpAll` triggers on move/delete/resize/edit/pageNums; extended `Controller.move` with `{ allowSpill, usePageBottom }`.
- `src/ui/modals/simpleModals.js` & `src/ui/workspace/interactions.js` — Added `askMagnetOverflow()` confirmation dialog; live drag stops cleanly at page bottom (`{ lockPage: false }`) and applies 2D `{ dx, dy }` shift previews; releasing while `hitBottom` prompts confirmation to move overflowing lower blocks to a new blank page in one undo step.
- `src/i18n/tr.js` & `src/i18n/en.js` — Added 5 synchronized keys (`joinSinglePara`, `joinSingleParaHint`, `magnetOverflowTitle`, `magnetOverflowBody`, `magnetOverflowMove`).
- `tests/fix57PolishAndMagnet.test.mjs` — Added 9 new unit & real-PDF regression tests covering every change.

## (e) Verification & Exact Results
- `node --test tests/fix57PolishAndMagnet.test.mjs`: **9/9 pass, 0 fail** (including real `MEB İNGİLİZCE SORULAR.pdf` p1 & p4 verification).
- `node --test tests/*.test.mjs`: **476 total (`469` pass, `0` fail, `7` skipped)** — zero regressions.
- Line-count check across `src/`: **`OVER700: []`** (all files `<= 700` lines).
- i18n parity check: **`I18N_SYNC: true 598 598`**.

## (f) Remaining Notes / Next Milestone
- Manual visual spot-check in browser recommended on the user's test PDFs (especially Before/After hold on MEB p3/p4, `Düzenle` on Görsel 6/7/8/10, `"Tek paragraf yap"`, and 4-way Mıknatıs + bottom overflow confirmation dialog).
- Ready for next user-directed milestone (e.g., Görsel Modu mini drawing toolbar or Office-to-PDF bridge when the user decides).
