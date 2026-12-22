# fix49 — a text linked to its bubble/box fits the bubble's inner area; edited story text uses the closest bundled font

Date: 2026-12-11 00:49 (Europe/Istanbul). On fix48. User approved the rule (t185u "Katılıyorum").

## Problem
fix46 Adım 5 wrapped an edited linked text at its own old line width and did not let it grow, so on belge2 p3
"I have music on / Tuesday." + " and Friday afternoon" shrank 11 → 7.5 pt although the bubble had room.
Story text is built with Carlito (storyTextEntries `carlito()`); unedited it draws the original outlines, edited it fell back to Carlito.

## Change (general)
- `src/core/insertedBlocks.js`: `linkedInnerArea(text, mate)` — inner area of the linked bubble/box: the part around
  the text centre that is equally far from both edges (a tail/bulge on one side is not counted), less 8 % per side and
  1.5 pt for the outline. `applySingleInsertedEdit(..., frame)` / `fitToOrigArea(..., fr)`: with a frame the fit
  width/height are the inner area (never smaller than the text's own lines); font shrinks only if it still overflows,
  0.25 pt steps; the block keeps its alignment edge / centre and vertical centre, clamped into the inner area.
  Unlinked texts: unchanged. A text-changing edit switches `font` to `ins.editFont` (and runs styled with the old
  library family follow) unless the user picked another font.
- `src/app/editCommands.js`: finds the linked mate and passes its inner area.
- `src/engines/text/fontMatch.js`: `closestFontFile(glyphs, bold, italic)` — matchFont on the most used original font.
- `src/engines/story/storyTextEntries.js`: stores `ins.editFont` (first layout still Carlito → unedited look/geometry unchanged).
- `assets/fonts/manifest.json`: ComicRelief aliases + casual handwriting names (shantell, gluten, patrick hand, indie flower,
  kalam, sniglet, gaegu, architects daughter, caveat). Why Carlito/Liberation won before: Shantell Sans / Gluten hit no alias,
  so metrics picked a plain sans.
- `tests/fix49.test.mjs` (5 tests).

## Checks
- Tests: 430, 427 pass, 3 skipped, 0 fail. Golden after-fix49: 76 %, baked 0, missing 16; 19 PNGs pixel-identical to after-fix48.
- belge2 p3 music bubble: 3 lines (the line break after "on" is a separate paragraph), 10.75 pt, ComicRelief, inside the bubble
  (last line close to the bottom outline). Long addition on "Oh, you are Michael!": 8.75 pt, inside. belge1 p1 Gluten bubble
  "What's your favourite lesson?" + " Tell me": 12 pt kept, ComicRelief, inside. No-op Uygula on two bubble texts: geometry/size identical.
- Shots: /workspace/fix49/shots/ (music-orig-fix48-fix49.png, long-compare.png, box-b1p1-compare.png, *-1-stage.png).
- Not checked: PDF export of edited bubble text; Düzenle stage still shows Carlito while typing; vector-box (inserted.box) texts untouched by this path.
