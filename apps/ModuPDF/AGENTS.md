# AGENTS.md — PDF Flow by Owari

## Özet (Türkçe)
PDF Flow by Owari, tarayıcıda yerel (çevrimdışı) çalışan bir PDF düzenleyicisidir: sayfaları bloklara (modüllere) ayırır,
blokları taşıma/bölme/silme ve "Düzenle" penceresinde metin, görsel ve tabloyu düzenleme imkânı verir.
Öncelik sırası: **1) görsel sonuç (çıktı orijinal gibi görünmeli), 2) düzenlenebilirlik, 3) sadelik.**
Kurallar: her adımda tek ve odaklı değişiklik yap, ilgisiz kodu yeniden düzenleme, her değişiklikten sonra birim testlerini çalıştır,
yeni bağımlılık ekleme, internet kullanma. **Belgeye, sayfaya, metne veya şablona özel spesifik kod/kural ASLA yazılmaz; yalnızca evrensel PDF/geometri/model kuralları yazılır.** Hiçbir değişiklik yapılmadan "Uygula"ya basmak sayfayı DEĞİŞTİRMEMELİDİR.
Kullanıcıya görünen tüm metinler Türkçedir (`src/i18n/tr.js`, İngilizcesi `en.js` ile senkron tutulur).
**Çoklu-Ajan Günlük Kuralı (Zorunlu):** Herhangi bir değişiklikten önce `Read me.txt`, `AGENT_ARCHITECTURE_AND_HANDOFF_EN.md` ve `agent_logs/INDEX.md` + son günlükleri oku; **her kod/mimari değişiklikten sonra** `agent_logs/` klasörüne tarih-saat damgalı (`YYYY-MM-DD_HH-mm_<kisa-ad>.md`) özet günlük ekle ve `agent_logs/INDEX.md` dosyasını güncelle.

---

## 1. What the app is
- Vanilla JavaScript ES modules, no framework, no build step. Runs in the browser from a tiny local Node server.
- Opens a PDF with its own parser/interpreter (`src/engines/pdf`), segments every page into **blocks** (text blocks,
  pictures, tables, cards), and lets the user move / split / delete / insert blocks, and edit a block's content in the
  area editor (**Düzenle**). Export rebuilds the PDF (`src/engines/export`), keeping untouched content as the original vectors.
- Everything is offline. Third-party code lives in `vendor/` (pdf.js render, pdf-lib, tesseract.js + Turkish/English data).
- Priorities, in order: **visual result** (export must look like the original unless the user changed something),
  **editability** (text is real, editable text with its original look), **simplicity** (few buttons, predictable behaviour).

## 2. How to run
- Windows: double-click `PDF Flow by Owari.bat` (checks Node, starts `launch.mjs`, opens the browser).
- Any OS: `node launch.mjs` → http://127.0.0.1:4173/ (always port 4173; a running copy is reused/handed over; 4190 is
  skipped because browsers block it).
- Word (.docx) import/export is parked in `beklemede/word/` (see its README.txt); not loaded by the app.
- Unit tests (Node 20+, no browser needed) — run from the repo root after EVERY change:
  ```
  node --test tests/*.test.mjs
  ```
  All must pass (currently 430 tests). Skips only when a real PDF is missing: `tests/fixtures/signboard.pdf` /
  `worksheet.pdf` (3 tests; removed from the tree on 2 Dec, restore with `git show 9328f87:tests/fixtures/<f>.pdf`),
  belge1/belge2 uploads (2 tests; original path on the owner's PC, or `PDFFLOW_TEST_PDFS=<dir>` with belge1.pdf/belge2.pdf),
  golden live-text metric (1 test; only where `/workspace/golden` harness output exists — run `node /workspace/golden/run.mjs <tag>`).
  Single file: `node --test tests/ocrRegion.test.mjs`.
- Do NOT use `node --test tests/` (the folder form fails on this layout); use the glob above.
- Fixture PDFs used for manual checks live in `tests/fixtures/` (NOT shipped in the user's copy; ask the user for
  the PDF they are testing with instead): worksheet.pdf, report.pdf,
  signboard.pdf, scores.pdf (the user's score table), scoretable.pdf (synthetic copy, built by
  `tests/tools/makeScoreTable.mjs`), vector-i.pdf (built by `tests/tools/makeVectorFixture.mjs`).

## 3. File map (one line each)
App shell
- `src/main.js` — App class: ribbon commands (`cmd`), tools, keyboard, selection; mixes in `app/editCommands.js`, `app/pageModeCommands.js` and `app/ocrScan.js`.
- `src/app/editCommands.js` — insert text/image (`insertBlock`), open Düzenle (`editArea`), apply results.
- `src/app/pageModeCommands.js`, `src/app/storyQueue.js` — per-page 3-corridor mode toggle ("Görsel Modu") + background Story Mode queue.
- `src/core/session.js`, `controller.js`, `history.js` — document/pages state, commits (with `_modeEpoch` Görsel Modu undo guard), undo/redo steps.
- `src/core/autosave.js`, `imageStore.js` — last document + edits kept in IndexedDB; pictures stored once by content hash + `collectSessionImageIds` pruning.
- `src/core/magnetFlow.js`, `pageOps.js`, `freeOps.js` — "Mıknatıs" re-flow (blocks below follow), page operations.
- `src/core/areaObjects.js` — turns selected blocks into editor objects (`decomposeBlocks`) and back (`applyObjects`).

PDF reading, segmentation and 3-Corridor routing
- `src/engines/pdf/*` — lexer, objects, filters, decryption, fonts/cmaps/encodings, content `interpreter.js`, `glyphRecover.js` (broken Unicode).
- `src/engines/pdf/analyze.js` — per page analysis (atoms + segmentation), cached in the session.
- `src/engines/segmentation/atoms.js` — interpreter output → text lines (`textAtoms`, with `decor` for decorative fonts) and graphics (`gfx`).
- `src/engines/segmentation/segment.js`, `cluster.js`, `mergeTextRuns.js`, `diagramIslands.js`, `watermarks.js`, `badgeTemplate.js` — atoms → column/section-split blocks, `_diagramLocked` shapes, layer ordering; a badge/highlight box is claimed by its text before any photo island; a 1..n / a..g badge sequence of photo cells = one block.
- `src/engines/story/pageModes.js` — per-page 3-corridor router (`modular` / `flatBg`-`story` / `safePatch`).
- `src/engines/story/storyConvert.js`, `storyTextEntries.js`, `storyShapes.js`, `storyVisuals.js`, `storyPixels.js`, `storyHelpers.js` — lossless PNG visual-island + live-text pipeline, bubble detection, strict Z-order; `storyConfidence.js` — shape confidence (closed, rect/rounded/ellipse fit, flat inside, text inside); a frame is redrawn as a vector box only at >= 0.95.
- `src/engines/image/scanRegionOps.js` — marquee region cut/move/delete for Visual Mode ("Görsel Modu").

Text model and editing
- `src/engines/text/textModel.js` — lines → paragraphs, list markers, columns, table cells (`extractGridTable`, option tables).
- `src/engines/text/editSession.js` — one editable text model per block part.
- `src/engines/text/applyEdit.js`, `layout.js`, `richStyle.js` — re-typeset edited text with original fonts and character styles.
- `src/engines/text/vectorGlyphs.js`, `src/engines/verify/*` — letters drawn as vector shapes; text verification (incl. background OCR).

Area editor (Düzenle) — shared state object `T` / `st` passed between files
- `src/ui/modals/areaEditor.js` — `openAreaEditor`: builds the modal, stage and text list; wires the parts below.
- `src/ui/modals/areaEditorObjects.js` — stage objects, text sections, page/grow limits.
- `src/ui/modals/areaEditorSync.js` — undo/redo snapshots (`commitSnap`), text changes synced back to the stage.
- `src/ui/modals/areaEditorShared.js` — clone helpers.
- `src/ui/modals/ae/aeStage.js` — stage pointer work: select, drag, resize, crop/pan, marquee, hit testing.
- `src/ui/modals/ae/aeToolbar.js` — top toolbar (Metin ekle, Görsel ekle, **Metin tara**, Köprü, Sil, Kırp …), rich-text row, Uygula/İptal.
- `src/ui/modals/ae/aeTable.js` — table entry; `aeTableGrid.js` (detect grid, slots, artwork), `aeTableOps.js` (live layout `syncColTable`, insert/delete row/column), `aeTableChrome.js` (table controls/styles).
- `src/ui/modals/ae/aeLineStack.js` (separately drawn lines with one pitch = a stack; Satır aralığı moves them), `aeGrowBg.js` (the merged background picture grows downward, middle row repeated, corners kept), `aeFitRoom.js` (page out of room → uniform font shrink, typed size kept, 6.5 pt floor).
- `src/ui/modals/ae/aePhotoGrid.js` — photo grids; `aeTextNav.js` — keyboard navigation in the text list; `aeVerify.js` — verification UI.
- `src/ui/workspace/insertedSvg.js` — live text layer: inserted/story text drawn as SVG `<text>` on top (never baked into canvas pixels).
- Original PDF text is live too: `src/engines/render/glyphCapture.js` lifts glyph outlines out of every pdf.js render (`disableFontFace`, prototype patches + `CaptureCanvasFactory`; patterns/masks/blends stay baked) and `src/ui/workspace/glyphLayer.js` draws them as SVG paths on top (each glyph owned by one part, `assignGlyphs`; rest = page layer `glyphPageEl`). Never bake lifted glyphs back into a canvas, except snapshots/export via `drawGlyphSvg`.
- `src/ui/workspace/previewStash.js` + the stash in `rasterCache.js` — evicted previews/rasters kept as PNG blobs (32 + 24 MB) so a revisit is ~0.3 s.
- `src/ui/modals/sectionEditor.js`, `richText.js`, `richToolbar.js`, `boxControl.js` — the text list rows, rich text, "Metin kutusu".

OCR "Metin tara"
- `src/engines/ocr/ocr.js` — tesseract.js wrapper (one worker, loaded on first use, offline), `ocrWords(canvas, psm)`.
- `src/engines/ocr/ocrRegion.js` — pure pixel logic: merge passes, group words into items, letter clusters, background look/cover patch. Unit-tested.
- `src/app/ocrScan.js` — `ocrSeeds(page, rect, {skip, textRects})`: renders the region at high resolution, masks real text, reads, returns seeds.
- `src/engines/ocr/paddle.js` + `paddleWorker.js` — PaddleOCR engine (PP-OCRv5 mobile det + latin rec, onnxruntime-web WASM in a worker,
  `vendor/ort`, `assets/models/paddle`). Any Paddle load/run error or timeout falls back to Tesseract with a toast.
  `restoreTurkishLetters` (trDict.js) repairs ı/İ/ş/ğ/ç/ö/ü in Paddle output. Details: `docs/OCR-motoru-paddle.md`.
- "Sayfayı tara" opens `openScanDialog` (simpleModals.js): **Hızlı** (Paddle only) / **Kaliteli** (default: Tesseract + Paddle in parallel,
  voted per word by `ocrFusion.fuseWords`) + "Arka planı temizle" (`bgClean.cleanScanImage`, scanned pages only; the page becomes one
  cleaned `_cleanBg` image behind the text). Prefs in `localStorage['pdfflow.scanPrefs']`. `scanCurrentPage({ mode, cleanBg })`.
- Signatures / stamps / pen-written parts / logo zones: `pageStructure.inMarkUnsure` keeps only words both engines agree on; the rest stays
  original image. `page.keepOriginal` = areas given back by "Bir alanı eski hâline döndür" (`app.restoreArea` → `areaOps.restoreOriginalArea`,
  OCR patches carry `ocrId`); OCR never reads there again.
- `coi-serviceworker.js` (vendored gzuidhof/coi-serviceworker 0.1.7, MIT; first script in index.html): on static hosts without COOP/COEP
  (GitHub Pages) a service worker adds them (one self-reload on first visit, guarded by sessionStorage) so ORT runs multi-threaded.
  It no-ops when the page is already isolated (launch.mjs). Everything must stay same-origin (COEP).
- OCR always renders the page itself at the OCR resolution (`ocrScan.ocrBase`), never stretches the on-screen raster — that blur cost ~10 points.

Workspace
- `src/ui/workspace/workspace.js`, `pageView.js`, `interactions.js` — pages, block elements, mouse tools; `visibleCenterOf`, `pageAtCenter`. `selOutline.js` — outline copy of text covered by a selected picture (display only).
- `src/engines/text/boxInset.js` — shape-aware left/right inset for text alignment inside a box. `src/engines/story/storyLinks.js` + `src/model/blockLinks.js` — near-certain text-in-bubble links (select/move/resize together, Çöz unlinks, Düzenle edits the text).
- `src/ui/workspace/compose.js`, `rasterCache.js` — page rasters and region composition (whole-pixel copies).
- `src/ui/workspace/scissors.js`, `cropTool.js`, `contextMenu.js`, `floatingToolbar.js` — split, crop, menus.

Export
- `src/engines/export/exporter.js` — entry; `pageComposer.js` (per page: original content + changed parts in paint order),
  `partBuilder.js` (a block part as PDF operators), `vecRules.js` (vector border/rule redraw), `inserted.js`/`insertedText.js`
  (inserted items), `fontEmbedder.js`, `imageExport.js`, `docStructure.js`.

Story pages (fix37/38)
- `src/engines/story/storyGlyphs.js` — captures the original glyph outlines per story text group (`ins.orig`); `src/engines/text/origText.js`
  (`origValid` = outlines are shown/exported only while the text is unedited; an edit falls back to bundled Carlito),
  `src/engines/render/glyphGeom.js` (merged glyph path runs, shared with `ui/workspace/glyphLayer.js`),
  `src/engines/render/pieceEdges.js` (`healPieceEdges`/`extendPiece`: seam fix for abutting picture pieces, see `PageView.abutting`),
  `plausibleEnclosure` in `storyHelpers.js` (a bubble frame much larger than its text is dropped: the bubble stays in the image),
  `PageView.textSpillOrder` (text blocks that spill onto a neighbour stack above it).
  `inheritSiblingIndent` (`editSession.js`) keeps the first-line indent of a paragraph cut across two text parts on replace-all.

## 4. Invariants and decisions (do not break these)
1. **No-op Uygula changes nothing.** Opening Düzenle and pressing Uygula without edits must leave the block
   pixel-identical (also no shift of blocks below). Any new feature must keep this. Tables: an unchanged cell never
   widens its column (`aeTableOps.js`, column width step).
2. **NBSP** (U+00A0) counts as a normal space when comparing text, so a no-op does not "change" text with NBSPs.
3. **Clipped list numbers**: glyphs drawn wholly outside their clip area are invisible; they are NOT editable text,
   but they still mark where a paragraph starts (`atoms.js` `clippedAway`).
4. **Original bold/italic** are written into the character styles on open, so they are normal toggles; what the editor
   shows is what is drawn. Removing a style counts as a change.
5. **Vector borders**: frames, rules and underlines of stretched parts are redrawn as vectors (thickness/colour/dash kept), never stretched pixels.
6. **Display sharpness**: original content is shown from page rasters as whole-pixel copies at the real device pixel
   ratio (max 3x, ~36 MP cap); raster cache is size-capped.
7. **Tables**: a ruled grid is detected from horizontal/vertical segments (`extractGridTable`). Rules may be ONE stroke
   or MANY touching pieces (browser/Word tables draw one piece per cell) — pieces that touch (gap ≤ 2pt) count as one
   line. Small framed boxes inside cells (e.g. red score boxes) are cell content/artwork, not grid lines.
   "Orijinal" table style re-uses the source artwork. Unchanged cell previews are not re-rendered on Uygula.
8. **Duplicate text layers** (bold copy over a thin copy) are merged only when the two lines really overlap
   (same baseline ± half the size). Never merge lines from different places (e.g. "Sayfa" header vs "Sayfa 1" cell).
9. **Insert placement**: new text/image goes to the centre of what the user currently sees (workspace or Düzenle
   stage), clamped to the page/area. Right-click "insert here" uses the clicked point. A new item glows (thick ring)
   until the user drags it once; the glow is CSS only, never exported.
10. **Metin tara (OCR)** lives in the Düzenle toolbar between "Görsel ekle" and "Köprü": draw a rectangle on the
    preview (Esc cancels), can repeat. Region is rendered from the page at ~5 px/pt. Real/editable text in the area is
    masked first and any OCR word overlapping it >30% is dropped (never duplicate text); only-real-text selection →
    toast "Bu metin zaten düzenlenebilir, taranmadı.". Each separate word group → its own text item/row.
    The FULL original word box (+margin) is covered immediately by a patch tied to the original position:
    flat/gradient background → painted with the fitted background; busy → filled with the surrounding main colour and
    the new text gets a "Metin kutusu". Deleting the item restores the pixels. Nothing is saved before Uygula (one undo step).
11. **Turkish UI**: every user-facing string goes through `t('key')` with keys in BOTH `tr.js` and `en.js`.
12. **Offline**: no CDN, no network calls, no telemetry. Fonts and OCR data come from `vendor/`/`assets/`.
    `launch.mjs` sends COOP/COEP (cross-origin isolation, needed for multi-threaded WASM): never load anything cross-origin.

## 5. Rules for making changes
- One focused change per step. Do not refactor, rename, reformat or "clean up" unrelated code.
- Keep each file under ~700 lines; if a file must grow past that, split by feature with the same exports
  (see how `aeTable*.js` and `areaEditor*.js` were split) in a separate, behaviour-neutral step.
- No new dependencies (npm or vendor). No build tools. Plain ES modules only.
- After each change: `node --test tests/*.test.mjs` must pass. For editor/segmentation/export changes also open
  worksheet.pdf, report.pdf, signboard.pdf and scores.pdf, open Düzenle on several blocks and press Uygula without
  edits — the page must look exactly the same, and the export must look the same.
- Prefer fixing the detection step that is wrong over adding a special case later in the pipeline.
- **Never write document-, page-, word-, or template-specific hacks or heuristics; every rule must be universal (pure PDF semantics, geometry, and model ownership).**
- Comments in code are short and explain WHY. Commit messages describe the user-visible effect.
- Never touch `vendor/`. Keep `src/core/version.js` in step with releases.

## 6. Düzenle (area editor) UI decisions
- The user must have full freedom in Düzenle: every text style (bold, italic, size, font, colour, spacing) can be
  set or removed, with or without a selection.
- Font size: −/+ buttons plus a "pt" number field. "Orijinal yazı tipi" works without a selection (whole item).
- "Satır aralığı" (line spacing, `ls`) previews live; negative values are allowed and kept.
- Öne getir / Arkaya gönder are small icon buttons; the font dropdown sits on the top row (no wrapping).
- Plain text: the modal stays narrow. Only when the area contains images, the images are shown side by side and the
  modal widens. Tables with many columns (6–7+) widen the modal too.
- Text is centred in the editor but keeps the original line breaks (first/last word of each line), so it looks the same as the page.
- An empty / unreadable cell (e.g. an invisible Symbol-font list mark) is dropped, never shown as an empty box.

## 7. Known limitations and open work (do not "fix" without the user asking)
- Metin tara: the exported PDF's invisible text layer still contains the old OCR'd words; a selection must start
  inside the preview; mixed real+image selections are only lightly tested.
- Rounded frames are stretched, not redrawn as vectors.
- Waiting for the user's go-ahead (do not start on your own):
  C) allow splitting a block whose text was edited (currently blocked by `editedNoSplit`);
  D) side-by-side signboard cards are grouped as one horizontal block — should become separate blocks;
  E) after resizing an original block, re-render it crisp ~150 ms after mouse release.
- Skipped for now: wrapping text around images.
- One hairline remains inside one p3 "?" icon of pdf2 (white line inside the island PNG itself, not at a piece edge); story text that was edited uses Carlito (original-font outlines only while unedited).

## 8. Mandatory Multi-Agent Change-Log Protocol (`agent_logs/`)
Because this repository is developed iteratively across multiple AI agents and sessions, **every AI agent must follow this handoff rule without exception**:
1. **Before writing or planning changes:** Read `AGENTS.md`, `Read me.txt`, `AGENT_ARCHITECTURE_AND_HANDOFF_EN.md`, `agent_logs/INDEX.md`, and the most recent log file(s) in `agent_logs/` to align with the owner's vision, current 3-corridor architecture, and prior fixes.
2. **After EVERY completed code, UI, or architectural change (before your final reply):**
   - Create a new timestamped markdown file inside `agent_logs/` using local date & time:
     `agent_logs/YYYY-MM-DD_HH-mm_<short-kebab-slug>.md`
   - Append a chronological row to `agent_logs/INDEX.md`.
   - Include in the log: **(a)** Timestamp & agent/session summary, **(b)** User's goal & problem being solved, **(c)** Root causes identified, **(d)** Exact files modified & what changed, **(e)** Commands/tests run & exact results, **(f)** Remaining known issues or next milestone.
