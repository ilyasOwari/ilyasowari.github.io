# fix42: S2 (all visible text live and on top) + S3 (split along real shapes and ink)
- **Timestamp:** 2026-12-10 00:10 (Istanbul) — Grok Bot
- **User Goal:** S2 and S3 together, on top of fix41 (no OCR, no S4/S5). Every visible PDF text run becomes live text on top, never baked into or scaled with a picture. Pictures are split along real shapes and ink with minimal layers.
- **Architecture (story pages), one ordered pipeline with no page-specific rules:**
  1. All visible glyphs become text groups, and vector bubbles become enc boxes. Invisible Tr 3/7 text stays dropped.
  2. `storyPieces.planPieces()` plans the page.
     - Frames: the smallest filled path ≤ 25 % of the page that holds text. Tiled table cells (≥ 2 neighbour frames at gap ≤ 2) are not frames.
     - Locked diagrams are united.
     - Hitboxes are assigned with sequential stickiness.
     - Membership: an element ≥ 60 % inside a frame; a fill + border duplicate (sameBox); or a tiny mark within 8 pt.
     - "over" elements (painted after the frame and covering > 10 % of the frame shape) go to pass B.
  3. Pass A renders without frames, makes the exterior paper transparent and keeps filled shapes opaque (`keepShapesOpaque`), then runs `storySplit.splitPieces()`.
     - Ownership: the last painted object on a 1 pt grid.
     - Merge when weighted contact ≥ 10 % of the smaller perimeter; a colour step counts 0.35.
     - Page-size sheets are disowned. Tiny pieces join a ≥ 4× bigger neighbour within 8 pt.
  4. Pass B renders frames and over elements, splits them, and `stackPieces()` sets the z order.
  5. `storyVisuals.buildStoryBlocks()`: picture pieces below, all text on top. Pieces are alpha-masked PNGs, or JPEG when ≥ 98 % opaque.
- **Removed dead code:** preserved modular/table/clock/comic paths in storyVisuals, `segmentAlphaIslands`, `findClockDialGlyphs`. The parked `beklemede/word` test still names old functions; it is not part of the test run.
- **Golden (baseline-fix41 → after-fix42):**
  - live-text metric 28.4 % → 76 %. liveTop 225 → 603, liveOwned 512 → 174 (all g6 modular text grouped with its live box, which is the preferred behaviour), baked 40 → 0, missing 16 → 16.
  - Image blocks 258 → 312, canvas layers 240 → 154, pixel diff mean 4.46 → 4.39.
  - The 16 missing runs are the same as in the baseline: the ELO logo text is covered by the harness "Düzenlenebilir" chip, and 4 thin "____." underlines measure as low ink.
- **Tests:**
  - New `tests/fix42Split.test.mjs` (11 tests) with `tests/tools/splitFixture.mjs`.
  - Tests rewritten for the new API: storyConvert, uxFixesBatch, stabilization7/8, feedback5, storyAndCropFixes, storyDiagramGlyphs. The uxFixesBatch star-strip preserved-table test was deleted because preserved tables no longer exist.
  - Box: 402 tests, 399 pass, 3 skip (missing fixtures), 0 fail.
- **Visual:** `/workspace/fix42-shots/{before,after,compare,iso}`. Move and resize isolation: othersChanged [] for all tried blocks.
- **Open items:**
  - Bubble text moves with its bubble only when the two are grouped.
  - Some classroom label frames merge with desks.
  - Small bubble outline gaps where bubbles overlap.
  - Elif p5 pixel diff 7.62 → 7.95.
