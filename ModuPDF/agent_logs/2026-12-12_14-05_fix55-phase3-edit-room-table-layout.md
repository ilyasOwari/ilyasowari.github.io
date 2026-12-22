# fix55 — Phase 3: Normal-Mode Line Growth, Column-Safe `fitBack`, Multi-Block `Düzenle` Order, Table Sliver Merge & `"Tablo"` Promote Button
- **Timestamp:** 2026-12-12 14:05 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** Execute Phase 3 addressing normal-mode extra-line right gap & premature font shrinking (`Ek Madde 2`), multi-block `Düzenle` reading order + column/table separation (`Görsel 6 & 7`), phantom `<8pt` table column/row slivers & per-cell background fills (`Görsel 8`), and a `"Tablo"` ribbon button next to `"Satır başı"` for symmetric `>= 2×2` non-table grids (`Görsel 14`).
- **Root Cause:**
  1. `applyEdit.js` widened horizontal `usableR` and ran the `maxLines` shrink loop even when the user explicitly added new paragraphs via Enter with vertical room available.
  2. `aeFitRoom.js` `roomBelow` measured to the lowest block on the page instead of summing occupied heights (`cascadeRoomBelow`), underestimating available vertical gap room; `photoOps.js` `fitBack` pulled widened 2-column blocks toward `page.w / 2` across the gutter.
  3. `areaObjects.js` / `areaEditorObjects.js` / `areaEditor.js` flattened multi-block selections without preserving source block `_groupId`, column order, or table-vs-prose row boundaries; `aeRowSync.js` pushed all lower items regardless of horizontal `overlapX` and skipped tables below growing stems.
  4. `textModelTables.js` & `aeTableSlots.js` kept `<8pt` phantom border slivers as extra columns/rows and sampled thin border strokes or full-table backdrops over per-cell fills.
  5. Symmetric `>= 2×2` non-table grids in `Düzenle` had no one-click promotion to the table editor.
- **Changes Made:**
  - `src/engines/text/applyEdit.js` — avoided horizontal widening/crushing when explicit new paragraphs are added and vertical room exists; clamped `growX`/`growLeft` to drawn line bounds when shrinking.
  - `src/ui/modals/ae/aeFitRoom.js` — added `cascadeRoomBelow` summing free inter-block gaps below `R` and wired it into `fitLinesToRoom`.
  - `src/model/photoOps.js` — kept `fitBack` within the block's detected column (`detectPageColumnsFromPage` / `columnForSpan`) on 2/3-column pages.
  - `src/core/areaObjects.js`, `src/ui/modals/areaEditorObjects.js`, `src/ui/modals/areaEditor.js`, `src/styles/blocks.css` — preserved `_groupId` per source block, added column-aware `sortSectionsByRowBand`, prevented cross-group / prose-vs-cell row mixing, and added `.te-group-sep` visual dividers.
  - `src/ui/modals/ae/aeRowSync.js` — enforced `overlapX || isRowChoice` on `rowGrow > 0.5` and allowed tables strictly below a growing stem to shift down cleanly.
  - `src/engines/text/textModelTables.js`, `src/ui/modals/ae/aeTableSlots.js` — added `<8pt` sliver coordinate pruning (`pruneSliverCoords`) and improved `origPalette.cellFills` sampling (ignoring `<= 6pt` strokes, preferring cell-specific fills over backdrop).
  - `src/ui/modals/ae/aeTablePromote.js`, `src/ui/modals/ae/aeToolbar.js`, `src/i18n/tr.js`, `src/i18n/en.js` — added `detectSymmetricGrid`, `promoteGridToTable`, `aeConvertTableHint`, and the `"Tablo"` button right next to `"Satır başı"`.
  - `tests/fix55Phase3EditRoomTableLayout.test.mjs` — added 8 tests covering all Phase 3 fixes.
- **Verification & Results:**
  - `node --test tests/fix55Phase3EditRoomTableLayout.test.mjs tests/polish8Items.test.mjs tests/fix43.test.mjs tests/tableStyle.test.mjs tests/auditAndNewFixes.test.mjs tests/uxFixesBatch.test.mjs` — `67/67` passed.
  - `node --test tests/*.test.mjs` — `462` total: `458` passed, `0` failed, `4` skipped.
  - `OVER700: []` (all `.js/.mjs/.css/.html` files `<= 700` lines).
  - `I18N_SYNC: true 593 593`.
- **Next / Open Items:** Ready for Phase 4 (vector `part.clip` cutouts for vector PDFs + 3.5K high-DPI cutouts for scanned PDFs in `"Görsel Modu"`, `Ek Madde 1`) when user confirms.
