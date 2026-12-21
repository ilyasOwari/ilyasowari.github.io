# fix43 — line spacing in merged blocks, alignment inside a box, selection outline, text-in-bubble links
Timestamp: 2026-12-10 18:41 (Europe/Istanbul)

## Goal
Four approved items (owner, Turkish): (1) Satır aralığı on separately drawn lines merged with their background box,
the box grows, blocks below are pushed, page out of room → uniform font shrink; (2) left/center/right inside a box with
shape-aware inset + manual drag; (3) outline copy of text covered by a selected picture; (4) group text with its
bubble/box only when near-certain. All rules geometric/general (no PDF/page/section-specific condition).

## Root causes
1. Row-card sync pulled rows together when a line got shorter after an edit (Carlito vs glyph outline height) and
   ignored ls changes; separately drawn lines (one text object each) had no notion of a stack, so Satır aralığı changed
   nothing; the merged background picture never grew; fitBack moved an overflowing block *up* (nearestFree).
2. applySingleInsertedEdit always centred the text (fixedBox.ox) whatever the alignment; layoutInserted had no right
   alignment. Manual drag: syncTextObj re-laid out the text at `_base.x` and dropped the drag; plus the Uygula
   dirty check ran *after* the final text sync, which re-measured untouched inserted text → a no-op Uygula widened
   the banner box (484 → 509 pt) and moved it.
3. A single selection is lifted to z 15, so live text lying on the picture disappears behind it.
4. Story conversion never related a text to the bubble piece around it.

## Changes
- `ae/aeLineStack.js` (new), `ae/aeGrowBg.js` (new), `ae/aeFitRoom.js` (new), `ae/aeRowSync.js`, `areaEditorSync.js`:
  stacks, keep-pitch, ls per same-kind gap, choices centred on their statement once rows are spread, background
  picture grows (middle row repeated), fit-to-room shrink (typed size kept, 6.5 pt floor, toast tr/en).
- `core/areaObjects.js` + `model/photoOps.js` `pushFreeBelow`: floating blocks under a grown block move down by the same amount.
- `ae/aeToolbar.js`: dirty measured before the final sync (no-op Uygula identical).
- `ae/aeStage.js` + `areaEditorSync.js`: a dragged text keeps its shift through re-layout (`_ocrShiftX/Y`).
- `engines/text/boxInset.js` (new), `core/insertedBlocks.js`, `engines/text/insertedLayout.js`: alignment ox from
  shape-aware inset (rect 0, round r/2, pill/oval/bubble/custom 0.3·min(w,h) + base), right alignment, manual drag
  (fixedBox.manualX/Y), legacy centred boxes untouched.
- `ui/workspace/selOutline.js` (new) + `pageView.js` + `styles/blocks.css`: outline overlay, display only.
- `engines/story/storyLinks.js` (new), `storyVisuals.js`, `model/blockLinks.js` (new), `main.js`, `interactions.js`:
  links; select expands to the link, multi drag/resize moves both, Çöz unlinks, Düzenle edits only the text.
- i18n: aeFitMinSize, aeFitTypedSize (tr/en 592/592). tests/fix43.test.mjs (8 tests).

## Verification
- Box: 410 tests, 407 pass, 3 skipped, 0 fail (PDFFLOW_TEST_PDFS=/workspace/fix40-work).
- Golden after-fix43: textMetric 76 %, baked 0 (identical to fix42).
- Screenshots /workspace/fix43/shots/{before,after}: item1-tf-* (ls 4 / 10, page bottom → shrink), item1-push-*
  (block below pushed 54 pt), item2-banner-* (noop identical, left, right, center, drag), item3-messi-*, item4-bubble-*.

## Open items
- Font-fit can overshoot the 8 pt page margin by ~4–5 pt (box bottom 838.9 of 842.25 at ls 10); the heading row shrinks with the lines.
- Row-card rows that are dragged by hand still snap back on the next sync (only free text objects keep drags).
- Link detection is geometry only (no pixel check that the piece is a closed outline); resize-together not screenshot-verified.
- Optional move/resize isolation re-run (belge1 p3 classroom) not done.
- Undo inside Düzenle does not restore the fit-shrink sizes separately (they follow the section values).
