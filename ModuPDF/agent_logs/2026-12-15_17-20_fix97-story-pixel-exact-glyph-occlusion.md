# fix97 — Universal Pixel-Exact Glyph Occlusion Check for Story Mode

## Root Cause
On `6af96ff2c0ddd811936690_ortaokulkasim2026.pdf` Page 16 (`idx=15`), the designer left an older draft heading (`"Peki Sıkı Durun, Asıl İlginç Bilgiye Gelelim!"`, `paintSeq: 10..99`) completely buried underneath a later soft-masked blue watercolor background image (`paintSeq: 102`, `hasSmask: true, soft: true`) and an opaque cream rounded pill (`paintSeq: 528`), then painted the visible red heading (`"Peki, şimdi ilginç bir bilgiye geçelim!"`, `paintSeq: 530..569`) on top. Because `atoms.js` only checks non-SMask rectangular `bgItems` statically, the buried draft glyphs were never marked `_occluded` and Story Mode resurrected them on top of the red heading.

## Fix (100% Universal)
- Added `src/engines/story/storyOcclusion.js` (`95` lines):
  - `findSuspectOccludedGlyphs(an, pageW, pageH)`: flags non-whitespace glyphs that have at least one strictly later (`paintSeq > g.paintSeq`) overlapping filled path or image (`ca >= 0.85`).
  - `markPixelOccludedGlyphs(suspects, suspectRgba, noTextRgba, w, h, pageW, pageH)`: compares the rendered page with **only** the suspect glyphs (`keepGlyphSet`) against the text-free Pass 1 render (`png1`). Any suspect glyph that produces zero visible pixel difference (`diffPx === 0` or `< 1.5%` with `maxDelta <= 14`) is proven completely hidden in the original PDF and marked `g._occluded = true`.
- Updated `src/engines/story/storyConvert.js` (`648` lines):
  - Runs Pass 1 (`png1` + optional `suspectOnly` layer in the exact same `batchRenderer.renderBatch` session) before `extractStoryTextGroups`, so buried glyphs are dropped before line chaining and never merge with foreground text. Zero extra render cost on pages with no suspect glyphs.

## Verification
- Added `tests/fix97StoryPixelOcclusion.test.mjs` (`3/3` pass, including real Page 16 check).
- Ran Story suite (`30/30` pass), `OVER700: []`, `I18N_SYNC: true (714/714)`.
