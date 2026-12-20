# fix81 — Tablo `T.rowCount` Satır Kayması, Mıknatıs Varsayılan Açık + `Ctrl + Sürükle`, ve `Düzenle` Önizleme / Başlık Sırası / %40-%60 Yerleşim
- **Timestamp:** 2026-12-13 22:46 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Tabloya satır eklendiğinde alt satırın iki satır arasındaki çizgiye kaymasını düzeltmek.
  2. Mıknatıs'ın varsayılan olarak açık gelmesi ve serbest geçişin `Alt` yerine çakışmasız `Ctrl + Sürükle` ile çalışması.
  3. `Düzenle` içinde görseli olmayan Story metin bloklarında üstte önizleme alanı açılmaması, üstteki başlığın (`2.Read the statements...`) 3. sıraya düşmemesi, görsel olduğunda pencerenin `%40` üst görsel / `%60` alt metin bölünmesi ve ardışık hücre satırları arasındaki fazla boşlukların daraltılması.
- **Root Cause:**
  1. `aeTable.js` açılışta `T.rowCount = cellRows.length` atıyor, `aeTableStruct.js` (`insertRowAt` / `deleteRow`) `cellRows`'u değiştirirken `T.rowCount`'u güncellemiyordu; `syncColTable()` eski satır sayısı kadar dönüp son satırı çizginin dışına/üstüne bırakıyordu.
  2. `aeToolbar.js` `shouldShowStage()` genel `o.addedText` kontrolü yaptığı için Story Mod'un kendi metin bloklarında da (görsel yokken) üst görsel sahnesini zorla açıyordu.
  3. `areaEditorObjects.js` (`isManualMerge`) dikey örtüşme şartı olmadan `Math.abs(g.b.y0 - band.y0) <= 16` kullandığı için girintili üst başlığı 1. satırla aynı yatay banda alıp `x0`'a göre başlığı aşağı kaydırıyordu.
  4. `areaEditor.js` ardışık `TRUE/FALSE` eşleşmiş cümle satırları arasına gereksiz `.te-group-sep` ayırıcıları (`margin: 6px`) ekliyordu.
- **Changes Made:**
  - `src/ui/modals/ae/aeTableGrid.js`, `src/ui/modals/ae/aeTableStruct.js`, `src/ui/modals/ae/aeTableOps.js` — `T.rowCount = cellRows.length` her yapısal değişimde ve `reindexRowAndColMeta()` içinde güncellenir; yeni satır yüksekliği ve metin üst boşluğu komşu satırla uyumlu hesaplanır; `_offsetInRowUi >= 1 * sc` ile çizgi üstüne kayma engellenir.
  - `src/core/session.js`, `src/ui/workspace/interactions.js`, `src/i18n/tr.js`, `src/i18n/en.js` — `this.magnet = true`; `Ctrl + Sürükle` seçimi bozmadan serbest geçiş (`hasGlideKey`) yapar, sürüklemeden `Ctrl + Tık` yine çoklu seçim ekle/çıkar olarak çalışır; `tipMagnet` güncellendi.
  - `src/ui/modals/ae/aeToolbar.js` — Yalnız `"Metin ekle"` ile eklenen nesnelere `_aeAdded: true` verilir; `shouldShowStage()` Story metin bloklarını görsel sahneye zorlamaz.
  - `src/ui/modals/areaEditorObjects.js` — `isManualMerge` bant birleştirmede gerçek dikey örtüşme (`ov >= 30%`) zorunlu kılındı.
  - `src/styles/modals.css`, `src/styles/blocks.css`, `src/ui/modals/areaEditor.js` — Görselli `Düzenle` düzeni `%40` üst / `%60` alt olarak ayarlandı, `.te-group-sep` marjı daraltıldı (`2px`) ve ardışık `TRUE/FALSE` cümle satırları arasındaki gereksiz ayırıcılar kaldırıldı.
  - `tests/fix81TableRowCountMagnetCtrlAndAeLayout.test.mjs` — Yeni testler.
- **Verification & Results:**
  - Hedefli tablo, mıknatıs, düzenleyici testleri + `OVER700: []` + `I18N_SYNC: true (684/684)`.
- **Next / Open Items:** Kullanıcı tarayıcıda tablo satır ekleme, varsayılan Mıknatıs + `Ctrl + Sürükle` ve `Düzenle` düzenini doğrulayacak.
