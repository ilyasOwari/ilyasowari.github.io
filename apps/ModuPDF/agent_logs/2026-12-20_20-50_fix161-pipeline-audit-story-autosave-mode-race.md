# 2026-12-20 20:50 — `fix161` End-to-End Pipeline Audit: Story Worker Base Islands, StoryQueue ↔ Görsel Modu Race Guard, Autosave Corridor Resume & Orphan Link Cleanup

## (a) Timestamp & Agent / Session Summary
- **Timestamp:** `2026-12-20 20:50` (Local)
- **Session:** External 3rd-eye architectural audit + universal pipeline connection bug fixes (`fix161`).

## (b) User's Goal & Problem Being Solved
- Perform a full objective 3rd-eye architectural review of ModuPDF's 3-Corridor system (`modular` / `story` / `safePatch` Paint Mode) and proactively inspect/fix universal bugs in the end-to-end connections between:
  - `Düzenle` (Area Editor) → `Uygula` (applying edits to the page) → Export,
  - Background `StoryQueue` page conversion ↔ manual `"Görsel Modu"` (`safePatch`) switching,
  - Story Mode clean background guarantees (zero leftover anti-aliased ghost dots/lines when elements are deleted),
  - Browser `autosave` session persistence and corridor resumption.
- Strict constraint: 100% universal rules only (pure PDF/geometry/model ownership; zero document- or word-specific heuristics).

## (c) Root Causes Identified
1. **`storyConvert.js` Web Worker Base-Island `isFrame: true` Regression:**
   - Inside `convertStoryPage` (`src/engines/story/storyConvert.js`), the browser Web Worker branch (`if (workerBase)` for `plan.base`) pushed every base visual island with `isFrame: true`, whereas the main-thread fallback (which runs in Node.js tests where `canUseStoryPixelWorker()` is `false`) omitted `isFrame: true` on `plan.base` and set `isFrame: true` only on `plan.frames`.
   - Because `buildStoryBlocks` turns `p.isFrame` into `_storyFrame: true` and `recordDeletedFootprints` (`src/model/deletedFootprints.js`) intentionally skips `_storyFrame` blocks, **deleting base visual islands in the browser failed to record `storyFoot` footprints**, leaving faint anti-aliased dots/outlines on underlying Story pieces.
2. **`StoryQueue` ↔ `"Görsel Modu"` (`safePatch`) & User-Edit Race Condition:**
   - `StoryQueue` checked `page.version > 0` before launching `convertPage`, which awaits multi-pass async renders and worker flood-fills. If the user toggled `"Görsel Modu"` (`setPageMode('safePatch')` / `enableImageModeAllPages()`) or edited the page while `convertPage` was queued or mid-flight, `pageModeCommands.js` did not dequeue `page.id` from `storyQueue`, and `convertStoryPage` unconditionally overwrote `page.blocks`, `page._pageMode = 'story'`, and `page.initial` upon completion.
3. **`autosave.js` & `initDocumentCorridors` Corridor State Loss on Reload:**
   - `autosave.js` (`stateOf`) omitted `_pageMode`, `_modeEpoch`, `_storyNoop`, `_spillPage`, `_targetTier`, and `_pendingAutoPad`. Reloading a vector PDF page that the user had switched to `"Görsel Modu"` (`_pageMode: 'safePatch'`) reverted it to Modular Mode and reset `_modeEpoch`.
   - On restore, `main.js` forced `version: 1` onto *every* page—even unprepared pages where `p.blocks === null`—and `initDocumentCorridors` (`pageModes.js`) returned early without running `startBackgroundCorridorAnalysis`. Any multi-page Canva/Story document saved before background Story conversion finished permanently stalled unconverted pages at `version: 1`, preventing `StoryQueue` and `isPendingStoryPage` from ever converting them.
4. **`editCommands.js` Orphaned `_link` & `controller.js` Unreachable Residue:**
   - In `editCommands.js` (`editArea` → `onApply`), deleting all text in a bubble-linked (`_link`) Story text block or falling through to `applyObjects` (e.g., when checkboxes or extra objects were added in `Düzenle`) removed/replaced `orig[0]` while leaving `mate._link` dangling as a single-block half-link.
   - In `controller.js` (`_canCrossEntry`), 5 unreachable lines of copy-pasted `if (e.type === 'depot')` code referenced an undeclared `which` identifier after line 101 had already returned `true`.

## (d) Exact Files Modified & What Changed
- `src/engines/story/storyConvert.js`:
  - Removed erroneous `isFrame: true` from `workerBase.islands` (`plan.base` pass) so browser Worker mode matches main-thread `plan.base` parity and `recordDeletedFootprints` cleans anti-aliased remnants properly.
  - Added optional `shouldCommit` callback parameter to `convertStoryPage` so superseded background jobs abort cleanly before mutating `page.blocks` / `page.erase` / `page._storyConverted`.
- `src/app/storyQueue.js`:
  - Added `dequeuePage(pageId)` and skipped `safePatch` / `version > 0` pages in `enqueuePages`.
  - Captured `startVer` and `startEpoch` in `convertOnDemand` and `_drain` (`runWorker`), passing `shouldCommit` into `convertPage` / `defaultConvertPage` so concurrent `safePatch` mode switches or user edits are never overwritten by stale in-flight conversions.
- `src/app/pageModeCommands.js`:
  - Cleared `page.storyPending = false`, dequeued `page.id` from `this.storyQueue`, and bumped `page._modeEpoch` upfront (restoring on error) in `setPageMode` and `enableImageModeAllPages` to immediately invalidate any in-flight `StoryQueue` job for that page.
- `src/core/autosave.js`:
  - Persisted `_storyNoop`, `_pageMode`, `_modeEpoch`, `_spillPage`, `_targetTier`, and `_pendingAutoPad` in `stateOf`.
- `src/main.js`:
  - On session restore, assigned `version: 1` only to prepared/touched pages (`blocks !== null`, `_storyConverted`, `_pageMode`, `deleted`, `erase`, or `whiteBg`) while keeping untouched `blocks === null` pages at `version: 0`.
- `src/engines/story/pageModes.js`:
  - Updated `initDocumentCorridors` (`if (restore)`) to set `s.isStoryDoc` from `_storyConverted || _targetTier === 'flatBg'` and invoke `startBackgroundCorridorAnalysis(..., { onlyIds })` for any remaining unprepared source pages.
- `src/app/editCommands.js`:
  - Added `pruneOrphanLink` in `editArea` → `onApply` so deleting or replacing a linked block never leaves a lone half-link (`_link` with `< 2` blocks) on `p.blocks`.
- `src/core/controller.js`:
  - Removed unreachable duplicate `if (e.type === 'depot')` block referencing undeclared `which` inside `_canCrossEntry`.
- `tests/fix161PipelineAudit.test.mjs`:
  - Added 4 unit/regression tests covering `workerBase` `isFrame` parity + `recordDeletedFootprints`, `StoryQueue` mid-flight `safePatch`/`_modeEpoch` abort + `dequeuePage`, `autosave` + `initDocumentCorridors` restore resumption, `_canCrossEntry`, file line limits (`<= 750`), and 1:1 `tr.js`/`en.js` i18n parity.

## (e) Commands / Tests Run & Exact Results
- `node --test tests/fix161PipelineAudit.test.mjs` → **4 passed, 0 failed** (`1.85s`).
- `node --test tests/*.test.mjs` → **932 tests total: 922 passed, 0 failed, 10 skipped** (missing optional local PDF fixtures), duration `252.5s`.

## (f) Remaining Known Issues or Next Milestone
- All `AGENTS.md` §7 parked items remain untouched as instructed.
- Next optional product milestone (when owner requests): Capacitor native iOS/Android shell wrapper (`ModuPDF_Teknik_Mimari_ve_iOS_Rehberi.md`) with WebKit 12 MP canvas budget enforcement.
