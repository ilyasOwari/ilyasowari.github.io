# 2026-12-03 01:25 (Europe/Istanbul) — fix32: block ownership, move isolation, RAM

## User report
Moving one block changed other blocks (ghost copies, half-erased neighbours),
merging was too aggressive (whole-page blocks), residue rectangles/strips were
left behind, and the app used 2–3 GB of RAM. Core rule from the user: a block's
footprint is the union of its own parts and its own glyph/path ids, never its
bounding box; overlapping blocks may never erase, copy or absorb each other.

## Repro corpus
* `6th Grade Student's Book Revision - Kopya.pdf` (InDesign, 4 pages, modular).
* `_Elif Nur Özcan kişisinden belge.pdf` (Canva "5th Grade Theme 2", 8 pages, flatBg/story).
* Headless Chrome CDP harness (outside the repo): move every large block by
  (-18,+22), screenshot, count changed pixels outside old∪new rect, undo.

## Root causes and fixes
1. **Bounding-box footprints everywhere** (export, preview, screen).
   New `src/engines/segmentation/ownership.js`: every glyph / drawing item has
   at most one owner part (explicit keepG/keep → text-bearing part for glyphs →
   text owner for fills under text → smallest containing rect). Used by
   `partBuilder.buildSourceForms` (a part renders only what it owns),
   `preview.sourceForms`, `pageComposer` (a moved/deleted part vacates only its
   own elements) and `pageView` (overlapping parts render as transparent
   ownership previews instead of opaque raster crops). Deleted entries keep
   `pid` so their content stays owned and is not resurrected or taken over.
2. **Post-edit collision shield moved unrelated blocks.** `resolvePostEditCollisions`
   resolved every overlap on the page after any edit, using bounding boxes;
   tightly segmented source lines (16pt pitch, 17pt boxes) were pushed down when
   an unrelated block moved. Now it uses part rects and only resolves overlaps
   caused by this edit (`footprintSnapshot` before/after); pre-existing overlaps
   are left alone. `planMove` no longer flings a block that already touches a
   neighbour across the page (moves are fine as long as they do not dig deeper).
3. **Page-number / badge "dodge" special case removed** (user request).
   `dodgeFreeBadges` (controller) and `autoFloatPageNumbers` (session +
   pageNumbers.js) made page numbers free floating blocks that jumped around and
   also nudged small blocks away from moved ones. Page numbers are now ordinary
   blocks. The page-numbering feature (`pageNums`) and old-number detection stay.
4. **Residue rectangles**: moving a part painted a natural-colour hole rect over
   coloured cards in clean-base mode; now only diagrams punch such holes.
5. **Over-merging**: clusters merged when their bounding boxes intersected; now
   only when their member ink overlaps. A full-page "schema diagram" (Canva
   classroom illustration) was locked as one block and, in story mode, swallowed
   every glyph in its bbox → page 3 became one dead picture. Diagrams larger
   than 55% of the page are no longer locked, and story preservation of a
   diagram skips only its own keepG/keep (25 independent blocks instead of 1).
6. **Story cards**: dragging a card island carries the texts/icons drawn inside
   it (`src/model/storyCards.js`), instead of leaving them behind as a ghost.

## RAM
* `PageView._isActivelyProtected()` tested `this.crop || this.freeCrop`, which
  are tool objects present on every view → every page counted as protected and
  off-screen pages never released their base raster and part canvases.
  Now only an active crop protects; release also cancels in-flight renders.
* pdf.js page objects kept operator lists + decoded ImageBitmaps forever →
  `renderPage` calls `page.cleanup()` after rendering.
* Bounded caches: part previews 40 entries AND 24 MP; RasterCache 6 entries /
  24 MP; single page raster cap 20 MP → 8 MP (~290 dpi on A4).
* Removed the eager analysis of the neighbour page (only fed autoFloat).
* Measured (headless Chrome, DPR 2, PDF 2, after visiting all 8 pages):
  renderer RSS 1552 → 742 MB, GPU process 486 → 248 MB; memory-infra totals
  renderer 2243 → 1087 MB, GPU 1486 → 378 MB. Live page canvases 31 MP → 8 MP.

## Tests
* New `tests/blockOwnership.test.mjs` (L-shaped A containing B: ownership,
  move, delete) and `tests/moveIsolation.test.mjs` (no push of touching lines,
  pre-overlap move, L-shaped notch, story card carry).
* `uxFixesBatch` "move nudges small logo/badge" inverted: moving never nudges.
* Full suite: 369 tests, 364 pass, 0 fail, 5 skipped.
* Browser probe, PDF 1, 24 block moves on 4 pages: pixels changed outside the
  moved block = 0 for all 24 (old code: up to 146k px on pages 3–4).

## Known remaining
* PDF 1 p2: a photo block also contains the "6" badge and "e.g." plate
  (segmentation groups them); they move together with the photo.
* Peak RSS during the initial background story conversion is still ~1 GB.
