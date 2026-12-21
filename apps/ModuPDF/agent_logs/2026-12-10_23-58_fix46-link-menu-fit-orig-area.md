# fix46 — linked bubble+text = one block in the menus; Adım 5: edited text fits the original area
Timestamp: 2026-12-10 23:58 (Europe/Istanbul)

## Goal
Owner (Turkish): (A) clicking a text inside its speech bubble showed the multi-selection menu ("Blokları birleştir |
Hizala | Sil"); a link must show the normal single-block menu (Düzenle / Ortala / Çöz / Sil). (B) Adım 5: edited text
stays inside the original lines' left/right/top/bottom; it never grows past them, the whole block's font shrinks
instead. Universal rules only (geometry + the existing `_link`), nothing PDF/page/text specific.

## Changes
- `ui/workspace/floatingToolbar.js`, `ui/workspace/contextMenu.js`, `main.js`: `isLinkSelection` → single-block menu
  (toolbar), Çöz instead of Blokları birleştir (right click), Ortala moves the whole link (no Hizala menu); the swap
  arrows are disabled on a link (swap is one-block only and would tear the link apart).
- `core/insertedBlocks.js` `fitToOrigArea` (boxless inserted / Story texts, on Uygula): if the edited text is wider
  than the original lines it wraps at the original width; it keeps the original left edge (left), right edge (right)
  or centre, and the original top, growing downward only; a text linked to its frame cannot grow at all; whatever
  still overflows shrinks the whole block's font (and line step) together (floor 5.5 pt). Edits that still fit and
  no-op Uygula are unchanged. Boxed texts (fixedBox) already wrapped + shrank inside their box (unchanged).
- tests/fix46.test.mjs (3 tests).

## Verification
- Box: 420 tests, 417 pass, 3 skipped, 0 fail. Golden after-fix46 = fix45 (textMetric 76 %, baked 0, missing 16, liveTop 603, image blocks 332, canvas layers 154).
- Screenshots /workspace/fix46/shots/{before,after}: menu-* (toolbar, right click, Düzenle via toolbar and double
  click, Ortala, Çöz), fitA-* (linked bubble text longer → 11 → 7.5 pt inside the original area), fitB-* (free text
  longer → wraps at the original width, grows downward; before it widened 244 → 374 pt and ran off the page).

## Open items
- Story texts always fall back to Carlito when edited (the original glyph outlines are dropped); a closer library
  font (e.g. ComicRelief for comic fonts) is not chosen yet.
- The Düzenle stage does not preview the shrink; it appears after Uygula. Growing downward does not push blocks below
  in this path (fix43 push is for merged/grouped blocks).
- fix43 leftovers (banner 484→509 after centre, heading row shrink at ls 10, margin overshoot, undo of fit sizes) untouched.
