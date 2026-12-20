# PDF Flow by Owari — Handoff Document (Phases 1–3 Summary, Phase 4–5 Roadmap)

> Working folder: `f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari`
> **NEVER touch `d:\Owari Apps\PDF Flow by Owari`.** (It is the shell's default CWD; every command must start with `Set-Location "f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari"`.)

## 0. Hard Rules
- Every `.js/.mjs/.css/.html` file must be **<= 700 lines**. `src/main.js` is at 697 lines: **do not add lines there**; put new logic in separate modules.
- No new npm dependencies. Keys in `src/i18n/tr.js` and `en.js` must stay identical (currently 599/599).
- At the end of every phase: `node --test tests/*.test.mjs` (**0 failures**; currently 341 tests, 338 pass, 3 skipped), the 700-line check (`OVER700: []`), and i18n parity (`I18N_SYNC: true`).
- Priority order: **1) Sections must not scatter or overlap, 2) Text must stay editable.**
- Talk to the user in short Turkish.
- In tests, call `await loadStd14().catch(() => null)` before `analyzePage`; use `new FontCache(workDoc.context)`; `loadPdfLib` returns `{ doc }`.
- PowerShell has no `rg`; use `Select-String`.

## 1. What Has Been Done So Far

### Preliminary work
- Wrote an iOS/iPhone porting guide and a feature overview. Engine: browser-based JS (pdf-lib, pdf.js, a custom content-stream interpreter `interpreter.js`, segmentation, OCR).
- Fixed user-reported bugs: Story Mode freezes/queue, ESC to leave Edit, over-wide Ribbon, select-and-cut on scanned pages, table shrinking after "Apply", DOCX image/table import, overlapping text (`scanRegionOps.js`, `aeTable*.js`, `photoOps.js`, `storyConvert.js`, `aeRowSync.js`, `pageDigitize.js`, `docxMedia.js`, `docxImport.js`, `storyQueue.js`, `controller.js`, `storyHelpers.js`).

### Phase 1 — Merge Rules and Outer Frames (DONE)
- Column / multi-question / hybrid outer frames (`< 45%` of page area) are stripped (`_outerFrame`).
- Line/block merging: bold/italic/font/size/structural-start are hard stops, an intervening graphic is a hard stop, **14-line ceiling** per block.
- Files: `atoms.js`, `watermarks.js`, `cluster.js`, `mergeTextRuns.js`, `segment.js`, `storyHelpers.js`. Test: `tests/roadmapFaz1MergeAndFrames.test.mjs`.

### Phase 2 — Locked Diagram Islands (DONE)
- Coordinate grids, vector apparatus, and math formulas become one piece: `_diagram: true`, `editable: false`; inner labels/ticks (`<= 8pt`) are absorbed. Protected across Edit, PDF/Word export, and Story Mode; can be unlocked with `Çöz`/`ungroup`.
- Files: `diagramIslands.js` (new), `segment.js`, `watermarks.js`, `partBuilder.js`, `preview.js`, `areaObjects.js`, `docxExport.js`, `blockOps.js`, `storyVisuals.js`. Test: `tests/roadmapFaz2DiagramIslands.test.mjs`.

### Phase 3 — Zero Ghost (DONE)
- `interpreter.js`: the `sh` operator now yields a real bounding box from `/BBox` or `/Coords` (types 2/3) via `resolveShadingBox`; `atoms.js` treats shading as a fill.
- `watermarks.js`: an opaque image with only short labels (SUN/EARTH/MOON) is no longer classified as a watermark.
- `pageModes.js`: `heavyVectors` forces `flatBg` only if the graphics span `>= 42%` of the page area (one dense diagram no longer turns the whole page into a ghost).
- `orphanInk.js` (new): pixel-based detection of unsegmented ink, promoted to a selectable image block in `PageView.render()`; `_strippedFrames` is carried `segment.js → session.js`.
- `scanRegionOps.js`: `punchOriginRect` also punches the `b.erase` list of ghost/backdrop blocks; `canExtractGhostRegion` added. `interactions.js`: in any page mode, dragging a marquee over visible ink with no block creates a cuttable image block.
- Test: `tests/roadmapFaz3ZeroGhost.test.mjs` (5/5).

## 2. Phase 4 — Irregular Tables (TO DO)

**User goal:** A robust solution for irregular tables. If that fails, treat the table as a flat image and place the text over it at the same coordinates. Image-backed tables get no row/column insertion but must not break. Illustrations inside or next to a table (e.g. the dynamometer drawing) must not be absorbed into the table or any block; after "Apply" the picture must not be deleted or turned into a non-clickable ghost.

Relevant files: `src/engines/text/textModelTables.js` (568), `src/core/areaObjects.js` (538), `src/engines/export/partBuilder.js` (615), `src/engines/ocr/ocrTableBuilder.js` (393), `src/ui/modals/ae/aeTable*.js` (all < 500), `src/core/tableLayout.js`, `src/core/tableStyle.js`, `src/model/areaOps.js` (280), `src/engines/export/docxTables.js`. **Locate `extractGridTable` with `Select-String -Pattern extractGridTable -Path src -Recurse`.**

Steps:
1. **Reject table candidates with illustrations:** inside `extractGridTable`, if a candidate card/grid contains (or is adjacent to a cell containing) a vector/raster illustration (`gfx.kind === 'image'`, a complex path cluster, or a `_diagram` island), do not build a table; the illustration stays a separate selectable block and the text cells become their own block/table.
2. **Irregularity criteria:** compute an `irregular` flag from rowspan/colspan cells, uneven grid, `> 25%` empty or misaligned cells, and cell text overflow.
3. **Image-backed table mode (`_imageTable`):** when `irregular`, crop the table lines/fills from the page as one image (reuse Phase 3 cutout + `page.erase` logic so nothing is shown twice), and add each cell's text as a locked `inserted` text overlay at the same coordinates. Disable row/column add/remove; cell text stays editable; no overflow (fit text).
4. **"Apply" regression:** the `aeTable*.js` Apply flow must not shrink the table or delete a picture inside it; the picture must stay a separate selectable block (check the `photoOps.fitBack` + `areaObjects.decomposeBlocks` path).
5. **Export:** PDF (`partBuilder.js`) and DOCX (`docxTables.js`/`docxExport.js`) must write `_imageTable` as image + text overlay.
6. **Test:** `tests/roadmapFaz4IrregularTables.test.mjs` — (a) an illustrated card does not become a table, (b) an irregular grid becomes `_imageTable` with cell text kept at its coordinates, (c) size and picture survive Apply, (d) export does not throw.

## 3. Phase 5 — Split Tool and Collision Shield (TO DO)

**User goal:** Split must cut both horizontally and vertically in one action (`┼`); allow splitting anywhere freely (only between two lines it should snap exactly to the middle); draw a box to separate an area; after any edit, text/blocks must not overlap.

Relevant files: `src/ui/workspace/scissors.js` (284), `src/model/areaOps.js` (280, `splitArea`), `src/ui/workspace/interactions.js` (marquee `split` tool, ~513 lines — watch the limit), `src/model/clamp.js` (321), `src/engines/image/scanRegionOps.js`.

Steps:
1. **Single-click 4-way split:** add a `┼` mode to `scissors.js`: one click makes both a horizontal and a vertical cut; pass `{ cutX, cutY }` to `splitArea` so the block splits into 4 parts. If the cut lands inside a line, split at the glyph/line boundary; between two lines it snaps to the exact middle; elsewhere it is free.
2. **Draw-a-box separation:** drag a rectangle → extract the selected area as its own block (`areaOps` + `eraseArea`; reuse the Phase 3 marquee cutout logic); the surroundings split cleanly into 2–4 pieces.
3. **Scissors look:** a more original cursor/line style; the preview shows both horizontal and vertical lines.
4. **Collision shield `resolvePostEditCollisions`:** in `clamp.js` or a new `src/model/collisions.js`; after every edit/apply/move, overlapping blocks (table, text, image; excluding `_diagram`/`_ghostBg`) are pushed down/sideways, consistent with `storyConvert.resolveVerticalTextOverlaps` and `aeRowSync.adjustEnclosureAndSibs`; never beyond the page edge; one-step Undo via `Controller.commit`.
5. **Test:** `tests/roadmapFaz5SplitAndCollisions.test.mjs` — (a) `┼` split yields 4 parts with no text lost, (b) a mid-line split lands on a glyph boundary, (c) box separation extracts the right block, (d) two overlapping blocks are separated after an edit and undo restores them.

## 4. Verification Commands
```powershell
Set-Location "f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari"
node --test tests/*.test.mjs
node -e "import('node:fs').then(async fs=>{const path=await import('node:path');const over=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){if(['node_modules','vendor'].includes(e.name)||e.name.startsWith('.'))continue;const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(/\.(js|mjs|css|html)$/.test(e.name)){const n=fs.readFileSync(p,'utf8').split(/\r?\n/).length;if(n>700)over.push({p,n})}}})('.');console.log('OVER700:',JSON.stringify(over));const {default:tr}=await import('./src/i18n/tr.js');const {default:en}=await import('./src/i18n/en.js');console.log('I18N_SYNC:',JSON.stringify(Object.keys(tr).sort())===JSON.stringify(Object.keys(en).sort()))})"
```

## 5. Order and Risk
1. Phase 4 steps 1 and 4 (illustration separation, Apply regression) — low risk, high user impact.
2. Phase 4 steps 2–3 and 5 (`_imageTable`) — medium/high risk; export tests are mandatory.
3. Phase 5 step 4 (collision shield) — do this first within Phase 5, since it protects Split and editing.
4. Phase 5 steps 1–3 (`┼`, box separation) — medium risk; mind the `interactions.js` line limit and move new logic into a module.
