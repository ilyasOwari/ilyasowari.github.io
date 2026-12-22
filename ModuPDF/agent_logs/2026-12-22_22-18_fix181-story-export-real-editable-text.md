# fix181 — Export unedited Story text as real editable PDF `BT/ET` text (never dead vector outlines)

- **Timestamp:** 2026-12-22 22:18 (local time)
- **Agent / Session:** Execution agent (`fix181`)
- **User Goal:** Fix the critical export regression shown in `Deneme OLD.pdf` where exported Story pages became completely uneditable, unselectable, and unsearchable (with huge content streams).
- **Root Cause:**
  - Direct inspection of `C:\Users\Grandmaster\Desktop\Deneme OLD.pdf` showed pages 4, 5, and 6 had **`BT: 0, Tj/TJ: 0`** and up to **`46,102` vector path operators (`m/l/c`, `1.97 MB` stream on page 6 alone)**.
  - In `src/engines/export/insertedText.js`, whenever `origValid(ins)` was `true` (every unedited Story text block on a recomposed Story page), `insertedTextOps` called `origPdfOps(ins, ...)` to emit raw filled glyph outline paths instead of PDF text operators, and returned early.
- **Changes Made:**
  - `src/engines/story/storyTextEntries.js` — records `ins.origPdf = { srcIndex, glyphs, x, y, bw, bh, rot }` on Story text blocks (unique glyph indices from `group.glyphs`).
  - `src/engines/export/exporter.js` — pre-caches `b.inserted.origPdf.srcIndex` analysis before recomposing any page (supports copied/pasted unedited Story text across pages).
  - `src/engines/export/insertedText.js` — replaced `origPdfOps(...)` export path with `buildOrigTextForm(...)`, emitting a filtered Form XObject (`PFT*`) preserving the **original PDF font and real `BT/ET` text operators** (with exact affine matrix transform for moved/scaled/rotated blocks). Legacy blocks without `origPdf` fall through to real embedded TrueType `BT/ET` text — never dead vector outlines.
  - `tests/fix181StoryExportEditableText.test.mjs` — end-to-end tests verifying real `BT/ET` export for untouched Story text (`origPdf`), moved Story text (`+60pt` exact shift), legacy Story text fallback without `origPdf`, and `<= 750` line limit.
- **Verification & Results:**
  - `node --test tests/fix181StoryExportEditableText.test.mjs tests/origText.test.mjs tests/fix174Wave1P0.test.mjs tests/fix41S1.test.mjs` — `25/25` active tests PASS (`26` total, `1` golden skipped, `0` fail, `3480.9 ms`).
  - All modified JS files `<= 750` lines.
  - Live browser test intentionally skipped per standing user rule.
- **Next / Open Items:**
  - User can hard-refresh (`Ctrl+F5`), re-export the Story PDF, and verify pages 4–6 (and `assets/samples/Deneme.pdf` if they choose to re-export it) remain fully editable, searchable, and compact.
