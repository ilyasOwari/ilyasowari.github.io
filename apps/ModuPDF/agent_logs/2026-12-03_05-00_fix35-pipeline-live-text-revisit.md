# fix35 — single claim pipeline, live text on modular pages, open page first

**When:** 2026-12-03 03:20–05:00 (Europe/Istanbul). Base fix34 (73f5233). Not deployed.

## Goal
One priority pipeline (each atom claimed once), text as a live layer on every page mode, open page first,
fast revisits, lean RAM.

## Root causes / changes (commit by commit)
- step1a fe21779: segmentation is one ordered stage list (segment.js 660→113 lines, passes in blockMerges.js). No behaviour change.
- step1b e6d015e: <10% contact ignored everywhere; panel outline stays with its panel; bubble + sentence grouped;
  duplicate passes removed. Fixes pdf1 p2 bubbles, p3 panel, p4 QR-in-template.
- step2a 132d63d: pdf.js draws glyph outlines (`disableFontFace`); `glyphCapture.js` lifts them from every render;
  `glyphLayer.js` shows them as SVG on top, each glyph owned by one part. Photo captions are SVG text.
- step3 5d715b2/60a2918: open page analysed/converted first (prioritizePage read `app.s`); evicted previews/rasters
  stashed as PNG blobs → revisit 5.5 s → ~0.26 s.
- step4 bb11354: story backdrop JPEG on paper colour; OCR render cap 18 MP; image export cap 36 MP.
- step2b 0e57239: `isolateForeignBlockGlyphs` read `g.ucx` (absent on segmentation glyphs) → graphics lost word-art,
  panels re-drew paragraph text ("bold"). Fixed; glyph-only labels join their locked drawing.
- step1c a732701: a second layer of a locked drawing (same box) joins it — oturma desk icon was two twin blocks.
- step5 4120d4a: selected block z=15 inline (CSS rule was overridden) so its handles beat a neighbour on its corner.
- step6 56eca8a: glyph SVG = merged pt paths per paint run instead of one `<use>` per glyph (DOM 13.9k→1.9k nodes,
  renderer RAM back to fix34 level); stash budgets 32+24 MB.

## Verification
- `node --test tests/*.test.mjs`: 368 tests, 363 pass, 5 skipped, 0 fail.
- Fidelity vs direct pdf.js render: pdf1 p1–4 ≤8 px, replica 0, oturma p1 20 / p2 357 px (same as before), pdf2 unchanged.
- Move probes: pdf1 24 cases out 0; oturma 12 cases out 0 ghost 0. Resize probe pdf1 36 cases: shrink always works, 0 neighbours changed.
- RAM after visiting all pages: pdf1x3 (12 p) renderer RSS fix34 641 / fix35 638 MB; pdf2 (8 p) fix34 1079 / fix35 before step6 1233 / now ~683 MB.

## Known issues
- (fix36 check) Replace-all on pdf1 p1 no longer overprints or looks bold (fixed by step2b); the reflowed last paragraph loses its first-line indent (cosmetic).
- Canvas count not yet at the 3-layer model (non-text graphic parts keep own canvases).
- Story-page handwriting font not substituted (story text uses a fallback font).
- JPEG backdrop path not exercised by the test PDFs.
