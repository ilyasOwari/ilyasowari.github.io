# fix50 — letters wholly outside their clip are not drawn as live text and not offered as text

Date: 2026-12-11 00:54 (Europe/Istanbul). Worktree /workspace/fix50clip, branch fix50-clip, on fix48 (819d40d). Owner approved the rule ("uygundur").

## Problem (user's InDesign 6th-grade exam, /workspace/fix50/doc.pdf, 10 pages)
- The page draws a placed background form (Fm0). Inside it the labels "TEMEL EĞİTİM GENEL MÜDÜRLÜĞÜ" / "İNGİLİZCE" are repeated
  several times as real text, each clipped to the header/footer band. Viewers never show the copies outside the band.
- Cause 1 (confirmed in the app): the capture render (glyphCapture.js) records every glyph fill without the canvas clip,
  so the live glyph layer drew the clipped copies as visible text on pages 1-10.
- Cause 2 (found while fixing): atoms.js still built text atoms from lines made only of clipped-away letters, so the segmentation
  offered them as text blocks (a phantom "İNGİLİZCE" block on every page; header/footer blocks with negative heights stretched
  to the clipped copies off the page).

## Change (general rule: a glyph wholly outside its clip is invisible in the original)
- `src/engines/render/glyphGeom.js`: `dropClippedAway(G, an)` drops captured glyph records whose origin belongs to a glyph the analysis
  marks clipped away (same test as atoms.clippedAway); an origin that also carries a visible glyph stays; partly clipped glyphs untouched.
- `src/ui/workspace/rasterCache.js` ('live' raster) and `src/engines/story/storyGlyphs.js` (story text lift) apply it.
- `src/engines/segmentation/atoms.js`: a line whose letters are all clipped away is not a text atom (mixed lines, e.g. Word list
  numbers left of a clipped box, behave as before).
- `tests/fix50ClippedGlyphs.test.mjs` (2 tests).

## Checks
- `node --test tests/*.test.mjs`: 427 tests, 424 pass, 3 skipped, 0 fail.
- doc.pdf p1-2 before/after in the app: /workspace/fix50/shots/before-p1,2.png vs after2-p1,2.png (phantoms gone, rest equal to the original render).
  p3-10: b3-p*.png vs a3-p*.png differ only by the removed phantom "İNGİLİZCE" (p5 also ~240 px antialiasing noise, max 56/255).
- Golden (belge1, belge2, g6, elif; 19 pages): before-fix50 (819d40d) vs after-fix50: all 19 PNGs pixel-identical, 76 % / baked 0 / missing 16 unchanged.
- Not checked: Düzenle/Uygula and PDF export on doc.pdf; Görsel Modu/story pages of doc.pdf; part previews (renderPartPreview) do not get the filter.
- Seen but NOT fixed (same before): the footer "İngilizce" in the bottom-right pill shows only its "g" in the app (p1-10) —
  probable cause (not verified): the other letters are owned by the thin line part by centre (assignGlyphs: smallest part wins), which lists them in removedG.
