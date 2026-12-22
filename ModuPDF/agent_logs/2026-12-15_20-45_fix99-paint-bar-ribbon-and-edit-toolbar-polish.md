# fix99 — Paint Fill Bar Auto-Dismiss, Ribbon Visual Mode All-Pages, and Edit Modal Toolbar Polish

## Changes
1. **Paint Mode fill bar auto-dismiss (`src/ui/workspace/scanFillBar.js`, `src/ui/workspace/interactions.js`):**
   - Automatically closes the color bar (leaving the hole in its default/current white fill) when the moved cutout block is deselected or when the user begins a new rectangle/lasso draw.
2. **Ribbon "Görsel Mod" right-click -> "Tüm sayfalarda aktif et" (`src/app/appActions.js`, `src/app/pageModeCommands.js`, `src/main.js`, `src/i18n/tr.js`, `src/i18n/en.js`):**
   - Left-click toggles Visual Mode on the current page; right-click offers "Tüm sayfalarda aktif et" (`enableImageModeAllPages`).
3. **Ribbon "Öncesi / Sonrası" 2-line wrap (`src/styles/ribbon.css`):**
   - Constrains `span` width to `56px` so the label wraps cleanly onto 2 lines.
4. **Edit Modal toolbar & context menu polish (`src/ui/modals/ae/aeContextMenu.js`, `src/ui/modals/ae/aeToolbar.js`, `src/ui/modals/richToolbar.js`, `src/styles/modals.css`):**
   - Removed "Tek paragraf yap" from right-click menu.
   - Kept "Tek paragraf yap" always visible in the toolbar, disabled/dimmed when unusable.
   - Tightened `x²` / `x₂` gap (`gap: 0` on `.rt-v`, `margin-left: 0.5px`).
   - Removed red active background on "Satır aralığı" (now uses unified indigo active style) and closed its popover on any outside click.
   - Tightened Row 2 horizontal spacing (keeping `12.5px` font) and made `B I U` extra compact.

## Verification
- Tests pass (`8/8`), `OVER700: []`, `I18N_SYNC: true (719/719)`.
