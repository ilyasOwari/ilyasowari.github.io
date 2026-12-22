# fix108 — Whole-Word Ownership for Vertical, Horizontal & 4-Way Cross Splits

- **Timestamp:** 2026-12-16 00:38 (+03:00)
- **Session / Fix ID:** `fix108`

## 1. User Goal & Problems Solved
- Vertical (`Dikey`) and 4-way cross (`Dörtlü Kesme ┼`) cuts sliced letters mid-word across staggered multi-line paragraphs (e.g. `scho | ol!`, `creativ | e`, `cafete | ria`), whereas `"Seçerek Böl"` kept every word cleanly whole using 50% whole-word ownership.

## 2. Root Cause Identified
- `Scissors.handleClickCut()` (`src/ui/workspace/scissors.js`) emitted raw geometric line cuts without `boxSeparate: true`, bypassing `splitBoxArea`'s per-word `keepSet`/`dropSet` partitioning.
- `splitCrossArea()` (`src/model/splitOps.js`) called `splitPartsIntoRegions()`, which clipped each quadrant strictly geometrically without per-word ownership.

## 3. Exact Files Modified
- `src/core/boxSplitText.js` — Added `partitionPartWordsForRegions(an, b, p, regions)` assigning each whole word to the single region with largest overlap area (zero sliced or duplicated glyphs across all 4 quadrants).
- `src/model/splitOps.js` — Upgraded `splitPartsIntoRegions()` to partition words via `partitionPartWordsForRegions()`, expand sub-part clip rects cleanly around owned whole words, and pass `{ keepSet, dropSet }` to `makeSubPart()`.
- `src/ui/workspace/scissors.js` — Routed block-targeted `Dikey` and `Yatay` line cuts through `boxSeparate: true` so they share the exact same whole-word ownership engine as `"Seçerek Böl"`.
- `tests/fix108VerticalAndCrossWholeWordSplit.test.mjs` — Added 2 regression tests verifying zero sliced or duplicated glyphs across 4 staggered lines for both vertical and 4-way cross cuts.

## 4. Verification & Test Results
- `node --test tests/*.test.mjs`: **640 tests — 633 passed, 0 failed, 7 skipped** (exit code `0`).

## 5. Remaining Known Limitations
- Legacy 3-click `L-Kesim` mode is functionally redundant with `"Seçerek Böl"`; awaiting user preference on whether to remove it from the split toolbar for simplicity.
