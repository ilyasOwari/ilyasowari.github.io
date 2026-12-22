# fix54 — Phase 2: 2/3-Column Detection, Column-Centered Ortala, Table/Diagram Isolation, `keepG` Guard & `snapCut`
- **Timestamp:** 2026-12-12 13:50 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** Execute Phase 2 covering universal 2/3-column detection (`detectPageColumns`), column-centered `Ortala`, vertical table border (`vRule`) atom barrier, diagram vs. prose/table isolation, `keepG` glyph ownership guard, `groupRows` gutter/gap barriers (Option A: single embedded bitmaps stay whole), and horizontal `snapCut` in `splitBoxArea`.
- **Root Cause:**
  1. `alignOps.js` (`centerPage`) always centered relative to full `page.w`, ignoring 2-column / 3-column page layouts.
  2. `atoms.js` merged adjacent text glyphs across vertical table border lines (e.g. `A)` outside a table fusing with the first cell).
  3. `diagramIslands.js` merged separate diagram islands bridged by Pass C labels (`ub` instead of `coreUb`), pulled multi-line stacked prose inside curvy boxes (`1-2-3-4-5`), and let Pass B1 capture straight-ruled table cells (`4:00 p.m.` / checkmarks) as math fractions.
  4. `glyphLayer.js` `makePartSkipTest` only guarded `removedG` and did not exclude non-`keepG` glyphs owned by overlapping editable text/box parts.
  5. `groupRows` (`cluster.js`) and `blockMerges.js` only supported single-gutter detection and allowed wide horizontal gaps (`> 18pt`) to fuse adjacent tables/cards.
  6. `splitBoxArea` (`splitOps.js`) snapped X boundaries with `snapGlyphCutX` but left Y boundaries unsnapped.
- **Changes Made:**
  - `src/core/pageColumns.js` — new universal 1/2/3-column detector (`detectColumnsFromBoxes`, `detectPageColumns`, `detectPageColumnsFromPage`, `crossesAnyGutter`, `columnForSpan`) using explicit vertical dividers and whitespace corridors while ignoring running headers/footers.
  - `src/model/alignOps.js` — `centerPage` (`Ortala`) centers within the block's detected column on 2/3-column pages and full-page for cross-column spans.
  - `src/engines/segmentation/atoms.js` — built `gfx` before text lines and added `vRule` vertical table border barrier so outside labels never fuse with table cells.
  - `src/engines/segmentation/diagramIslands.js` — added `hasStackedProseParagraph` guard, straight-ruled table grid protection (`tableGridGfx`, `barTouchesVRule`, `isFractionTerm`), nearest-island Pass C label assignment, and `coreUb`-based island merging.
  - `src/ui/workspace/glyphLayer.js` — extended `makePartSkipTest` to also guard `keepG` on `diagram`/`obj` parts when an overlapping active non-watermark part owns those glyphs.
  - `src/engines/segmentation/cluster.js`, `blockMerges.js`, `segment.js` — wired `detectPageColumns` multi-gutter barriers and `hGap` cap (`18pt` general, `36pt` for visual badge card slots) into `groupRows` and merge passes.
  - `src/model/splitOps.js` — added horizontal `snapCut` snapping for top/bottom edges in `splitBoxArea`.
  - `tests/fix53Phase1UiZoomAlignUngroup.test.mjs` — fixed NFD filename lookup so real MEB Page 4 test runs.
  - `tests/fix54Phase2ColumnsSegmentationTables.test.mjs` — added 8 unit + real-PDF tests covering all Phase 2 items (`P4, P5, P7, P8, P9, P12, P20, P24`).
- **Verification & Results:**
  - `node --test tests/fixes4.test.mjs tests/fix54Phase2ColumnsSegmentationTables.test.mjs` — `11/11` passed.
  - `node --test tests/*.test.mjs` — `454` total: `450` passed, `0` failed, `4` skipped.
  - `OVER700: []` (all `.js/.mjs/.css/.html` files `<= 700` lines).
  - `I18N_SYNC: true 592 592`.
- **Next / Open Items:** Ready for Phase 3 (normal-mode line growth, multi-block `Düzenle` reading order + column/row separation, table phantom slot merge + `cellFills`, and `"Tablo"` ribbon button) when user confirms.
