# fix59 — Story/Inserted Text Font Fallback & Span Style Preservation + Paint Mode Eyedropper Fix
- **Timestamp:** 2026-12-12 21:53 (local time)
- **Agent / Session:** Antigravity (fix59)
- **User Goal:**
  1. Investigate and fix why a single word (`"lesson"`) inside `What's your favourite lesson???` rendered in a completely different chunky/rounded font inside `Düzenle` while the rest of the sentence rendered in regular `Carlito`.
  2. Fix Paint Mode (`safePatch`) color picker eyedropper (`renk damlası`) leaving the vacated hole white instead of applying the sampled color.
- **Root Causes:**
  1. **Two interacting causes behind the `"lesson"` font mismatch** (reproduced directly on `_Elif Nur Özcan kişisinden belge.pdf` p1, `tier: 'flatBg'`):
     - **A) `buildAddedTextModel` hijacking random PDF page font:** `insertedBlocks.js` (`buildInsPreparedEdit` / `insToStageObj`) created stage text objects with `addedText: true, refGlyphIdx: -1` and did not pass `ins.font`/`ins.color`. `editSession.js` (`buildAddedTextModel`) therefore picked the first upright 8.5–16 pt glyph on the PDF page — which on `_Elif` p1 is `1025 0 R` (`DAAAAA+Gluten-Regular`) — as `model.refGlyph`. Any character whose per-char `st.f` was missing fell back to `orig:1025 0 R` (`Gluten-Regular`), while surrounding characters with `st.f = 'lib:Carlito'` rendered in `Carlito-Regular.ttf`.
     - **B) `SectionEditor` dropping `<span data-rs>` style on bare-text edits / joins:** Editing or replacing text across a `.te-lb` line-break span (or deleting a `<span>` and retyping, or joining paragraphs with `joinWithPrev` which inserted `{ ch: ' ', s: null }`) caused Chromium to insert a bare text node directly under `.te-para` (`s = null`), making the typed word both display in the UI fallback font inside the editor row and trigger the `refGlyph` font jump in the stage preview.
  2. **Paint Mode Eyedropper (`scanFillBar.js`):**
     - `customInp` (`<input type="color">`) only bound `oninput` and omitted `onchange`. On Windows Chromium, picking a color with the `<input type="color">` built-in eyedropper frequently dispatches `change` (not `input`), or suffers COOP/COEP native EyeDropper quirks, leaving the hole white.
     - `fromHex` also lacked strict `/^#[0-9a-f]{6}$/i` validation, and `applyColor` did not deduplicate identical RGB commits.
- **Changes Made:**
  - `src/core/insertedBlocks.js` — propagate `insFont` and `insColor` on `basePart` (`buildInsPreparedEdit`) and stage object (`insToStageObj`).
  - `src/engines/text/editSession.js` — when `part.insFont` is set, skip random PDF page `refGlyph` lookup, construct synthetic `refGlyph` with `font: null` and `insColor`, store `model.insFont`, and prioritize `model.insFont` in `prepareFonts` (`fallbackFor`/`anyFallback`).
  - `src/engines/text/richStyle.js` — derive `defaultFam` from `model.insFont` in `prepareStyleFonts` and preload its bold/italic variants so toggling styles without explicit `s.f` stays in the block's font family.
  - `src/core/areaObjects.js`, `src/ui/modals/areaEditorObjects.js` — preserve `insFont`/`insColor` across `partOf`, `fromObjPart`, and `applyObjects` round-trips.
  - `src/ui/modals/richText.js`, `src/ui/modals/sectionEditor.js`, `src/ui/modals/sectionEditorOps.js` — add `captureEditStyle` + `applyTypedStyle` wired to `beforeinput`/`input`/`compositionend` to preserve `<span data-rs>` styles across bare-text insertions/deletions while leaving intentionally unstyled text untouched; make `joinWithPrev` inherit neighbor char style for its joining space; keep `pickUniformClearStyle` in library fonts on `insFont` story editors.
  - `src/ui/workspace/scanFillBar.js`, `src/styles/workspace.css`, `src/i18n/tr.js`, `src/i18n/en.js` — bind both `oninput` and `onchange` on `<input type="color">` with strict `parseHexRgb` validation, duplicate-RGB commit guard, and synced picker value; add a dedicated offline 1-click **in-page Eyedropper (`Damla`)** button (`[data-testid="sfb-eyedropper"]`, `samplePixelRgbFromCanvas`) that samples exact visible pixels directly from block/page canvases with live hover color preview, crosshair cursor, and `Esc` cancel.
  - `tests/fix59FontAndDropper.test.mjs` — 3 regression tests (`fix59.1`..`fix59.3`) covering `insFont` isolation, `richText` typed-style preservation, and `scanFillBar` hex parsing + `input`/`change` + in-page eyedropper.
- **Verification & Results:**
  - `node --test tests/fix59FontAndDropper.test.mjs` — `3/3` passed (`0` fail).
  - `node --test tests/*.test.mjs` — `486` tests (`479` pass, `0` fail, `7` skipped).
  - Real-PDF verification on `_Elif Nur Özcan kişisinden belge.pdf` p1: `model.refGlyph.g.font === null`, `model.insFont === 'Carlito-Regular.ttf'`, all edited runs (`"What’s your favourite"`, `"lesson"`, `"???"`) emit `fb:Carlito-Regular.ttf`.
  - `OVER700: []` (all `src/**/*.js` ≤ 700 lines; `sectionEditor.js` 692, `sectionEditorOps.js` 693).
  - `I18N_SYNC: true 600 600` (`tr.js` and `en.js` 100% synced).
  - All 11 modified ESM modules imported cleanly in Node.
- **Next / Open Items:** Ready for user verification in browser on `_Elif Nur Özcan` p1 (`Düzenle`) and Paint Mode (`Damla` + `<input type="color">`).
