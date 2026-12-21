WORD (.docx) — BEKLEMEDE / PARKED (fix34, 2026-12-03)

Word import, Word export ("Farklı kaydet > Word") and "Word'e ayarla" are parked.
Nothing here is loaded by the app (index.html / src never import this folder).

Contents (same relative paths as in the repo):
  src/engines/export/docxExport.js, docxTables.js, docxXml.js, zipStore.js
  src/engines/import/docxImport.js, docxMedia.js, docxZip.js
  src/engines/text/wordFonts.js, wordPrepare.js
  src/core/devFeatures.js            (Word unlock password gate)
  src/app/editCommands.word.js       (wordFontsState / applyWordFonts / saveDocx, cut from editCommands)
  src/ui/settings.word.js            (Word switch cut from the settings dialog)
  src/ui/common/progressPanel.js     (progress panel + its .css; only 'Word'e ayarla' used it)
  tests/*.test.mjs, tests/*.word.test.mjs   (Word tests; *.word.* were split out of mixed test files)
  i18n-keys.txt                      (removed tr/en strings)

To re-enable:
  1. git mv the src/ files back to their paths; paste editCommands.word.js methods back into
     the editCommands object (and its imports), settings.word.js back into openSettings().
  2. main.js: cmdState 'wordFonts' -> wordFontsState(); run 'wordFonts' -> applyWordFonts(), 'saveDocx' -> saveDocx().
     appActions.saveAsMenu: the two Word items behind isDocxEnabled().
  3. fileImport.js: isDocxFile / importDocxBytesAsPages branches; add .docx back to the accept lists
     (index.html #file-input, #merge-pdf-input, main.js merge input); errLegacyDoc text.
  4. Re-add the keys from i18n-keys.txt to BOTH tr.js and en.js; move the tests back to tests/.
Kept in src on purpose: checkBoxOps.cbDocxSymbol (5 lines), server/saasAuth 'export_docx' check.
