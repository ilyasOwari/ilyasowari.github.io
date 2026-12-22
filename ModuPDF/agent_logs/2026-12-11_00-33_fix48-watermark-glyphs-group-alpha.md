# fix48 — watermark tiles no longer swallow body glyphs; transparency-group alpha carried inside forms

Date: 2026-12-11 00:33 (Europe/Istanbul). Branch antigravity-review, on fix47 (13345f4).

## Problem (EBA exam, user's PDF)
- Grey tiled text watermark: each tile part owned (glyphLayer.assignGlyphs) every glyph whose centre fell in its rectangle,
  including body text; the tile's preview draws watermark glyphs only, so body letters (and some dotted leaders) vanished.
- Red "Dikkat! ..." watermark is a Form XObject (transparency group) drawn at ca 0.12 whose inner gs resets ca to 1.
  The interpreter reported it opaque → segmentation treated it as big real text, its box swallowed the red answer
  texts and merged p3 questions 5 and 6 into one tall block.

## Change (general rules)
- `src/ui/workspace/glyphLayer.js`: `assignGlyphs(G, parts, isWm)` — a watermark part owns only watermark glyphs;
  other glyphs skip watermark parts (makeWmRecTest builds the test). `pageView.js` passes it.
- `src/engines/pdf/interpreter.js`: a transparency-group Form run with outer alpha < 1 starts inside with ca=CA=1 and
  a factor `gs.ga`; every item (glyph, image, path, shading) reports `ca * ga`. Merged by hand with fix47's image `soft` flag.
- `tests/fix47eba.test.mjs` (patch made on fix46 in /workspace/fix47eba).

## Checks
- `node --test tests/*.test.mjs`: 425 tests, 422 pass, 3 skipped, 0 fail.
- EBA p1-3 re-rendered on the merged repo: pixel-identical to the patched-copy shots (/workspace/fix47/shots/a2-p*.png).
  Shots: /workspace/fix48/shots/m-p1..3.png. Selection shots sel-p3-q5.png / sel-p3-q6ans.png: Q5 (pictures+answers,
  y 67-341) and Q6 (heading, card box, lines, answers group y 573-691) are separate blocks.
- Golden `after-fix48`: 19 pages, textMetric 76 %, baked 0, missing 16 — same as after-fix47; all 19 PNGs pixel-identical (0 px > 40).
- Not checked: edit/Uygula + PDF export on EBA; the red watermark still paints behind text (original: on top, faint).
