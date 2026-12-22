# Fix89: Redesigned Unified "Düzenle" Toolbar Card, Contextual Stage Controls & "Biçimi temizle"
- **Timestamp:** 2026-12-14 19:02 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Hide the 5 stage-only buttons (`Sil`, `Kırp`, `Değiştir`, `↑`, `↓`) when the visual stage is hidden (Option 1 — plain text / table editing).
  2. Redesign the "Düzenle" modal top toolbar into a clean unified rounded card with two balanced frameless-button rows, crisp icons on every action, vertical group dividers, swatches moved to Row 1 beside font/size, standard `crop` icon on `Kırp`, double-arrow `replace` icon on `Değiştir`, responsive flex-wrap protection, and rename `"Stili temizle"` to `"Biçimi temizle"`.
- **Changes Made:**
  - `assets/icons/icons.js` — Added crisp 24×24 stroke icons (`textAdd`, `replace`, `paraStart`, `alignLeft`, `lineSpacing`, `charSpacing`, `textBox`, `checkBox`) and replaced yellow arrow `paraMarkSvg()` with a subtle pilcrow (`¶`) SVG using `currentColor`.
  - `src/i18n/tr.js` & `src/i18n/en.js` — Renamed `tblClearStyle` to `"Biçimi temizle"` / `"Clear formatting"` (`706/706` synced).
  - `src/ui/modals/ae/aeStyleMenu.js`, `src/ui/modals/charSpacePopover.js`, `src/ui/modals/boxControl.js`, `src/ui/modals/ae/aeCheckBoxPop.js` — Added matching leading icons (`erase`, `charSpacing`, `textBox`, `checkBox`) to each Row-2 control.
  - `src/ui/modals/richToolbar.js` — Added `swatchesInTools` (returning `swatchesEl`) and `afterFormat`, added `alignLeft`/`lineSpacing` icons to `alignBtn`/`spacingBtn`, and ordered Row 2 with vertical dividers (`Satır başı | Tek paragraf | B I U x² x₂ | Biçimi temizle | Hizalama | Satır aralığı | Harf aralığı | Metin kutusu | İşaret kutusu`).
  - `src/ui/modals/ae/aeToolbar.js` — Wrapped Row 1 + Row 2 in `.ae-toolbar-shell > .ae-toolbar-card`, placed `Sil / Kırp / Değiştir / ↑ ↓` inside `stageToolsEl` toggled via `stageToolsEl.hidden = !stVisible`, switched `bCrop` to `crop`, `bRep` to `replace`, `bAddText` to `textAdd`, `leadBtn` to `paraStart`, and moved color swatches into Row 1 beside font/size.
  - `src/styles/modals.css` — Styled the unified rounded card, ghost buttons, vertical dividers, segmented `- | 14 pt | +` size control, borderless `×` color reset swatch, and responsive `flex-wrap`.
- **Verification & Results:**
  - Verified toolbar assertions (`FIX89_TOOLBAR_CHECKS_OK`), related test suites, `OVER700: []`, and `I18N_SYNC: true (706/706)`.
- **Next / Open Items:** Ready for user visual inspection in browser across plain text, table, and image+text Edit modals.
