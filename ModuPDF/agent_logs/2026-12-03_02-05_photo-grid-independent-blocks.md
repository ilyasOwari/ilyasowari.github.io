# 2026-12-03 02:05 (Europe/Istanbul) — fix33: photo grids split into independent blocks

Report: seating-plan PDF (23 student photos + names per page) opened as ONE block.
* Page mode was already `modular` (clean) on both pages — the tier was not the cause.
* Causes (segment.js / cluster.js):
  1. `groupRows` joined every cluster in a horizontal band, so a row of photos became one block.
  2. `mergeSequentialGridBlocks` (photo-template rows) then stacked the rows into one 22–23-part block.
  3. `clusterAtoms` caption rule glued each name to its photo (one image+text part).
* Fix: `groupRows` never joins two clusters that each hold a picture; photo-template row merging is
  disabled (badge-sequence merging is kept); the caption glue applies only to small pictures
  (< 100 pt on a side), a real photo and its name are separate blocks.
* Blocks (page 1 / page 2): 6 → 50, 6 → 48 (23 image blocks + 23 name text blocks + title/date/logo).
  6th-grade PDF: 9/18/12/13 → 14/24/12/19 (picture rows and captions now independent); Canva PDF unchanged
  except page 4 (6→7). Move probe on the seating plan: 0 px changed outside moved block.
* Test: `tests/photoGrid.test.mjs` (4x5 grid → 20 image + 20 text blocks; fails on old code).
* Suite: 370 tests, 365 pass, 5 skipped.
* Open: on 6th-grade p2 the "4"/"6" badge digits stay inside their photo block (digit drawn on the photo).
