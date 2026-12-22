# fix47 — a masked image owns only its visible pixels in the story split
Timestamp: 2026-12-11 00:35 (Europe/Istanbul)

## Goal
belge1 p3: the classroom picture lost its bottom strip (floor, desk-leg bottoms, leaf) to the avocado block. The avocado is a later image with a soft mask whose top rows are transparent; `coverCells` gave it its whole bounding box, so it took the cells under its transparent top. General rule (user-approved): an image owns only its non-transparent pixels; fully opaque images unchanged; contact/joining rules unchanged.

## Root Cause
`storySplit.coverCells`: a non-path object covered its whole `box()` even where the image is transparent.

## Changes Made
- `engines/pdf/interpreter.js` — image item gets `soft` (SMask or Mask entry present).
- `engines/story/storySplit.js` — `coverCells` skips cells where `obj.ink` is 0 (images only); new `inkMask()`.
- `engines/story/storyConvert.js` — `setImageInk()`: one extra render of just the masked images (1 px/pt, base and frame pass) gives `ink`; on failure the image keeps its whole box. Overlapping masked images share the union (never worse than before).
- `tests/fix47.test.mjs` (3 tests).

## Verification & Results
- `node --test tests/*.test.mjs` — 423 tests, 420 pass, 3 skipped, 0 fail.
- belge1 p3 image blocks 32 → 31; avocado block (4,404,121x114) → (33,416,67x102); classroom block keeps full floor (side-by-side /workspace/fix47b/sidebyside_classroom_avocado*.png).
- Golden before-fix47 vs after-fix47 (separate worktree/ports): text metric 76 %, baked 0, missing 16 (unchanged); image blocks 332 → 330, canvas layers 154 → 152. Page images differ only on belge1 p3 (+ elif p3 = same page), belge2 p1 (+ elif p4 = same page: avocado outline edge pixels, 1 layer fewer), belge1 p1 / elif p1 (11 px). Others identical.

## Next / Open Items
- belge1 p1 11 px diff at (637,176)-(659,203) not examined further.
- belge2 p1 avocado edge differences are sub-pixel resampling after the piece got a tighter box; not compared against the original PDF.
