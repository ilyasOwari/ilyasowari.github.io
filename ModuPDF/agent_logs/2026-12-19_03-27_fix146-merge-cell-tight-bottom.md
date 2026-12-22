# fix146 — Ana Sayfa "Tek hücre yap" Alt Fazla Boşluk Düzeltmesi

**Tarih:** 2026-12-19 03:27  
**Kapsam:** Evrensel (`src/app/mergeTextCellCommand.js`)

## Kök Neden
Ana sayfadan sağ tık **"Tek hücre yap"** ile dikey aralıklı metin blokları birleştirildiğinde iki etki birleşerek son satırın altında bir ekstra `extraLs` (~10–14 pt) kadar boşluk bırakıyordu:
1. `mergeTextCellCommand.js`, `area.bottom = area.top + wantH` büyütürken `nextLastBaseline`'ı kaydırıyor fakat `applyEdit.js`'in okuduğu `area.lastBaseline` değerini güncellemiyordu (`A.lastBaseline` 1. satırda kalıyordu).
2. Tüm paragraflara (`Düzenle` -> `Satır aralığı` değerinin doğru görünmesi için) `extraLs` damgalandığından, `applyEdit.js` içindeki `tailLsOf(L)` son satırın altına da fazladan bir `extraLs` ekleyerek `e0.delta` ve dolayısıyla `computeEditedTextBox` yüksekliğini şişiriyordu.

## Uygulanan Değişiklikler
- **`src/app/mergeTextCellCommand.js`:**
  - `area.bottom` büyütülürken `area.lastBaseline += dhArea` da senkronize güncellendi (`aeAdjacentMerge.js` ile birebir uyumlu).
  - Tüm paragraflardaki `ls` stili korunarak (`Düzenle` arayüzünde doğru satır aralığı görünmeye devam eder), `applyTextEdit` sonrası `e0.delta` içinden yalnızca son satır altındaki yapay `extraLs * (e0.k || 1)` payı düşüldü.
  - Kutu yüksekliği `po.dh = Math.max(dh, wantH)` üzerinden gerçek son satır mürekkep altı (`runs`/`marks`) + orijinal birleşim yüksekliğini (`wantH`) tam sarıyor; PDF dışa aktarım (`partBuilder.js`) ve önizleme (`preview.js`) kesilmeden korunuyor.
- **`tests/fix146MergeCellTightBottom.test.mjs`:** 6 satırlı gerçek PDF üzerinde uçtan uca regresyon testi eklendi (`ls` korunumu, sıkı alt sınır ve son satır kesilmezlik doğrulaması).

## Doğrulama
- `node --test tests/fix146MergeCellTightBottom.test.mjs tests/fix138MainPageMerge.test.mjs tests/fix144FreeFlowMutexAndMergeLs.test.mjs tests/fix145WordTableAlignAndMergeScale.test.mjs tests/fix132AdjacentCellMerge.test.mjs tests/fix137EditorAndExport.test.mjs` → **24/24 geçti**.
- `src/app/mergeTextCellCommand.js`: 300 satır (`<= 700`).
