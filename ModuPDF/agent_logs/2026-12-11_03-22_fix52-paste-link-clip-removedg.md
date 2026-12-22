# fix52 — universal ownership & invariant fixes (paste `_link`, clipped-away part glyphs, `assignGlyphs` disowned/kept sync)

- **Timestamp:** 2026-12-11 03:22 (Europe/Istanbul)
- **Agent / Session:** Antigravity
- **User Goal:** Fix three zero-risk universal ownership/clipping bugs found during the full codebase audit, and permanently record the strict rule against document-, page-, word-, or template-specific hacks.
- **Root Cause:**
  1. `pasteSelection` (`editCommands.js`) and `_placePastePayload` (`pasteOps.js`) regenerated `b.id` / `p.id` on cloned blocks without remapping `b._link`, so pasting a linked speech-bubble + text pair bound the pasted copy to the original pair.
  2. `partBuilder.js` `textPred.removeGlyph` did not check `clippedAway(g)`, allowing glyphs 100% outside their PDF clip rect to appear inside `buildSourceForms` / `renderPartPreview` when a block is moved or resized.
  3. `glyphLayer.js` `assignGlyphs` assigned each captured glyph record to the smallest enclosing `p.src` without checking `p.removedG` / `p.edit.removeGlyphs` or `keepG` ownership, allowing an overlapping thin graphic part to steal letters from an enclosing text part and then drop them in its preview.
- **Changes Made:**
  - `src/model/blockLinks.js`, `src/app/editCommands.js`, `src/app/pasteOps.js` — added `remapClonedLinks(blocks, makeId)` and applied it to all block paste paths (paired links get a fresh shared `_link`; lone half-links are unlinked).
  - `src/engines/segmentation/atoms.js`, `src/engines/export/partBuilder.js` — exported `clippedAway(g)` and filtered clipped-away glyphs out of `textPred.removeGlyph`.
  - `src/ui/workspace/glyphLayer.js`, `src/ui/workspace/pageView.js` — factored `makeIdxOriginTest`, added `makePartSkipTest(an, parts, scale)` (refined in `fix52b` to strict Option A: skips `p.removedG` records only when another active non-watermark part legitimately owns them, while ignoring `p.edit.removeGlyphs` and `keepG` so Düzenle word deletions stay owned by the edited part and never resurrect on smaller overlapping lines or outer containers), and passed `skipPart` to `assignGlyphs`.
  - `AGENTS.md` — explicitly locked in the universal-rule invariant (no document-, page-, word-, or template-specific rules).
  - `tests/fix52UniversalOwnership.test.mjs` — expanded to 7 tests (`fix52.1`–`fix52.7`): paste `_link` isolation, `clippedAway` in `buildSourceForms`, real `analyzePage` overlapping thin line (`removedG` vs `textPart`), Düzenle word deletion (`edit.removeGlyphs`) over `pLine` + `pOuter` and real `findClusters`, disowned `removedG` with no other active owner, same-origin duplicate glyph guard, and real PDF corpus sweep (`belge1`/`belge2`).
- **Verification & Results:**
  - `node --test tests/fix52UniversalOwnership.test.mjs` — 7/7 passed (`0` fail, `0` skipped).
  - `node --test tests/*.test.mjs` — `439` tests (`435` pass, `0` fail, `4` skipped).
  - Line-count check (`<= 700`) — `OVER700: []`.
  - i18n parity check (`tr.js` vs `en.js`) — `I18N_SYNC: true 592 592`.
- **Next / Open Items:** Ready for user testing in the browser on real PDFs.
