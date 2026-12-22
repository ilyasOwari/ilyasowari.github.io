# Architecture Unification & Multi-Batch Stabilization Handoff

- **Timestamp:** 2026-12-02 22:21 (+03:00 local time)
- **Agent / Session:** Antigravity session (baseline log establishing `agent_logs/`)

## 1. User's Goal & Intent
The user wanted an **A4/A3 printable, offline, dead-simple PDF editor** without confusing multi-mode dropdowns or edge-case breakage across three core PDF types:
1. Clean Word/exam worksheets (`modular` corridor — native vectors & fonts).
2. Colorful Canva / heavily illustrated school worksheets (`flatBg`/`story` corridor — separated movable visual islands + live editable text always on top).
3. Scanned, outlined-curve, broken-Unicode, or visual-heavy low-text poster pages (`safePatch` — **"Görsel Modu"**).

After unifying the 3-corridor router, two comprehensive stabilization rounds fixed regressions caught on real teacher/textbook PDFs (`_Elif Nur Özcan kişisinden belge.pdf`, `1.pdf`, `2.pdf`, `3.pdf`, `4.pdf`, `Yeni Tuhaf.pdf`, `Friendship QUIZ`, `Good Friend / Bad Friend`).

## 2. Key Problems Solved & Root Causes

### Batch A — 3-Corridor Per-Page Unification
- Replaced confusing global 3-mode toggles with per-page `classifyPageTier` (`src/engines/story/pageModes.js`) and a single per-page **"Görsel Modu"** ribbon toggle (`src/app/pageModeCommands.js`).
- Replaced aggressive full-page flattening with `StoryQueue` background progressive conversion (`src/app/storyQueue.js`).

### Batch B — 8-Task Visual & Text Stabilization (`tests/stabilization8Tasks.test.mjs`)
- Restricted `canExtractGhostRegion` to `safePatch` only (`scanRegionOps.js`).
- Separated angled wooden signboards cleanly and converted original PDF dark shadows (`Tr=1/2` stroke or drop-shadow glyphs) into editable `textStroke` (`autoLight: true`, disabled on dark colors).
- Fixed tilted line bounding width (`hypot`) and baseline grouping (`storyConvert.js`, `storyHelpers.js`).
- Added `src/engines/segmentation/diagramIslands.js` (`_diagramLocked`) so analog clocks, geometry triangles, and physics/chemistry schemas stay intact as one unit while keeping numbered question stems editable.
- Enforced `>= 98%` opaque gate for JPEG island encoding so transparent overlays stay PNG (`storyPixels.js`).

### Batch C — 7-Task Stabilization + 2.5 GB RAM Fix + 3 Safety Guardrails (`tests/stabilization7Tasks.test.mjs`)
1. **2.5 GB RAM Spike Fixed + Active-Page Guardrail:**
   - **Root cause:** `preview.js` `renderDoc()` saved uncompressed PDFs (`useObjectStreams: false`) and opened parallel unthrottled `pdf.js` workers; `PageView` allocated a duplicate full-page `this.orig` canvas on top of `RasterCache` (`36 MP` cap + `rootMargin: '900px 0px'`) and never released `.blockEls` child canvases in `setVisible(false)`.
   - **Fix:** `MAX_CONCURRENT_RENDERS = 2`, `useObjectStreams: true`, `pg.cleanup()`/`pdf.destroy()`, bounded `srcFormCache` (32 entries), removed duplicate `this.orig` canvas, lowered cap to `20 MP`, `rootMargin: '350px 0px'`, `RasterCache` `limit: 8` / `48 MP`, released offscreen `.blockEls` canvases **unless** selected, modal-open, cropping, or dragging/resizing (`_isActivelyProtected()`), and pruned orphan images via `collectSessionImageIds`.
2. **Blank White "Düzenle" Stage & Ghost Duplicates Fixed:**
   - **Root cause:** `storyConvert.js` Pass 3 omitted `storyBaseWipe: true` on `page.erase`, causing `insertedBlocks.js` `normalizeInsertedForEdit()` to bake white over `insimg`; `_diagramLocked` clocks weren't preserved into `Story Mode`; `drawBase` (`useCleanBase`) skipped moved/diagram holes and `paintBlock` raw-cropped overlapping `orig` regions; comic `pixelEraseRect` wasn't erased and multi-panel comic bubbles detached awkwardly when scaled.
   - **Fix:** Added `storyBaseWipe: true` + full-page wipe filter; preserved `_diagramLocked` items & glyphs cleanly in `storyVisuals.js`; punched moved/diagram holes in `drawBase` and routed overlapping parts through `renderPartPreview`; baked >=4-bubble comic panel bubbles cleanly inside comic PNGs (glyphs stripped) and applied `pixelEraseRect` white cleanup.
3. **Global 4-Tier Z-Order Locked:**
   - Enforced `0: backdrop -> 1: visual islands -> 2: boxed blocks & corner stickers -> 3: unboxed live text` across `storyVisuals.js`, `watermarks.js`, and `pageView.js` DOM `zIndex`.
4. **95% Confidence Bubble Rule + Tilted Line Order + Scene Continuity:**
   - Rejected clouds (`nCurves > 14`), spiky bursts (`sharpReversals >= 3`), tilted PDF-path bubbles, and `(1)(2)(3)` badge-attached shapes in `storyShapes.js`/`storyHelpers.js` so they remain crisp inside PNG visual islands.
   - Fixed rotated multi-line `hasInterveningBlock` & sorting (`ry` axis) in `storyConvert.js` and strengthened `sceneBoxes` continuity in `storyPixels.js`.
5. **Tight Line-Height (`0.72 * size`) & Glyph-Safe Clamping:**
   - Lowered minimum `lineStep` clamp from `0.95` to `0.72` in `storyConvert.js` (`storyTextEntries.js`) and `insertedLayout.js`, added vertical list overflow tightening (`L.h > origH`), and clamped `segment.js` `shrink()` against `ownedTextBox`.
6. **Break Full-Page Megablocks + Section-Heading Split + `free` Move Isolation:**
   - Prevented divider lines & large frames from acting as transitive glue in `cluster.js`; added `isSectionHeadingLine` and `splitOversizedTextBlocks` (`mergeTextRuns.js`) to split column gutters, `>= 10pt` gaps, and bold/uppercase section headings (`MAKING AN EXCUSE`, `EVENTS AND ACTIVITIES`).
   - Updated `dodgeFreeBadges` & collision shield in `controller.js` so dragging `free` visuals never pushes editable text blocks.
7. **Auto "Görsel Modu" for Low-Text Visual Pages + Isolated `Ctrl+Z` Epoch:**
   - Auto-classifies `<= 12` real words with `>= 45%` visual area (`!isRuledTable`) as `safePatch` in `pageModes.js` / `segment.js`.
   - Removed mode transitions from `undoStack` (`pageModeCommands.js`) and locked `Ctrl+Z` / `Ctrl+Y` inside `safePatch` to the active `_modeEpoch` (`history.js`, `controller.js`).
8. **File Size Compliance Split:**
   - Extracted `src/engines/story/storyTextEntries.js` from `storyConvert.js` so every `.js` file under `src/` stays `<= 700` lines.

## 3. Files Modified / Added Across Batches
- `src/engines/render/preview.js`
- `src/ui/workspace/pageView.js`, `src/ui/workspace/workspace.js`, `src/ui/workspace/rasterCache.js`
- `src/core/imageStore.js`, `src/core/insertedBlocks.js`, `src/core/controller.js`, `src/core/history.js`
- `src/app/pageModeCommands.js`, `src/app/storyQueue.js`, `src/main.js`, `src/engines/image/scanRegionOps.js`
- `src/engines/story/pageModes.js`, `storyConvert.js`, `storyTextEntries.js`, `storyShapes.js`, `storyVisuals.js`, `storyPixels.js`, `storyHelpers.js`
- `src/engines/text/insertedLayout.js`
- `src/engines/segmentation/cluster.js`, `segment.js`, `mergeTextRuns.js`, `watermarks.js`
- `tests/stabilization8Tasks.test.mjs`, `tests/stabilization7Tasks.test.mjs`
- Docs & handoff protocol: `AGENTS.md`, `Read me.txt`, `AGENT_ARCHITECTURE_AND_HANDOFF_EN.md`, `agent_logs/INDEX.md`

## 4. Verification Results
- `node --test tests/stabilization7Tasks.test.mjs tests/stabilization8Tasks.test.mjs tests/storyConvert.test.mjs tests/pageModes.test.mjs tests/uxFixesBatch.test.mjs tests/controller.test.mjs` -> **69/69 passed**.
- Real PDF verification on `_Elif Nur Özcan kişisinden belge.pdf` -> P2 clock + 5 flashcards cleanly preserved (`6` `_diagramLocked` blocks, `1035` dropped items); P3 spiky bursts stay PNG (`enc: null`) and tilted 3-line bubble reads `['We put our books', 'and notebooks in', 'it.']`.
- Line-count & i18n check -> `OVER700: NONE`, `I18N_SYNC: true` (`604` keys).

## 5. Next Planned Step
- Await owner's browser verification of Task Manager RAM usage and the 10 regression pages.
- Next feature once cleared: add a clean floating mini toolbar inside **Görsel Modu** (`Seç / Kes · Kalem · Fosforlu · Kapatıcı / Silgi · Metin`).
