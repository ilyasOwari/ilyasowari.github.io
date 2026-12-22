# fix64 (Faz A): Tablo Otomatik Vektörel Geçiş + Çizgi Modu + Kompakt Story Bar

**Tarih:** 2026-12-13 16:23  
**Kapsam:** Faz A'nın üç maddesi (evrensel kurallar, belgeye özel kod yok).

## Değişiklikler
1. **Tablo Çizgi Modu (`Çizgili | Yatay | Çizgisiz`):**
   - [src/core/tableStyle.js](../src/core/tableStyle.js): `TABLE_BORDER_MODES`, `applyBorderMode()`, `paletteFor(..., borderMode)`, `migrateTableStyle()`, `buildTableStyleProps(..., borderMode)` eklendi (eski kayıtlarla 100% geriye dönük uyumlu).
   - [src/engines/export/partBuilder.js](../src/engines/export/partBuilder.js): `isOrigPure` koşuluna `!tsStyle.borderMode` eklendi; kullanıcı `Çizgisiz` veya `Yatay` seçtiğinde `origLook` anında vektör çizime geçer.
   - [src/ui/modals/ae/aeTableProps.js](../src/ui/modals/ae/aeTableProps.js), [src/ui/modals/ae/aeTableSlots.js](../src/ui/modals/ae/aeTableSlots.js), [src/ui/modals/ae/aeTableSnap.js](../src/ui/modals/ae/aeTableSnap.js), [src/ui/modals/insertTableModal.js](../src/ui/modals/insertTableModal.js): `Kalıp` altına `Çizgi` (`Çizgili / Yatay / Çizgisiz`) butonları, canlı önizleme, Undo/Redo anlık kaydı ve yeni tablo ekleme modalı uyumu eklendi.
2. **Düzenli Tablolarda Satır/Sütun Ekleyince Otomatik Vektörel Geçiş:**
   - [src/core/tableRasterSample.js](../src/core/tableRasterSample.js): Düzenli tablo arka planının render edilmiş canvas piksellerinden hücre içi dolgu renklerini, tekdüzeliğini, iç/dış çizgileri ve baskın renk tonunu okuyan saf modül oluşturuldu.
   - [src/core/tableStyle.js](../src/core/tableStyle.js): `classifyRgbToBuiltInColor`, `hasUsableOrigPalette`, `resolveAutoVectorStyle` eklendi.
   - [src/ui/modals/ae/aeTableGrid.js](../src/ui/modals/ae/aeTableGrid.js) & [src/ui/modals/ae/aeTableOps.js](../src/ui/modals/ae/aeTableOps.js): Sadece metin düzenlemede orijinal görsele dokunulmaz. Düzenli (`!isIrregularTable`) bir tabloda satır/sütun ekleme-çıkarma (`markStructureEdited`) yapıldığında kullanılabilir vektör palet yoksa önce piksellerden gerçek renkler okunur; okunamıyorsa baskın renge göre hazır vektör stile (`Mavi / Yeşil / Kırmızı / Mor / Sarı / Renksiz`) otomatik geçilir ve alttaki statik raster arka plan gizlenir (Ctrl+Z ile geri alınabilir).
3. **Story Mod "Düzenlenebilir" Kutusunu Daraltma:**
   - [src/ui/modals/storyConvertBar.js](../src/ui/modals/storyConvertBar.js) & [src/styles/workspace.css](../src/styles/workspace.css): Kapalı halde yarı genişlikte kompakt hap (`max-width: 166px`), üst çubuğa tıklayınca açılan (`is-expanded`) ve açık halde bile ~%27 daha dar (`216px`, etiketler 2 satıra temiz kırılır) hale getirildi.
4. **Çeviri & Stil:**
   - [src/i18n/tr.js](../src/i18n/tr.js), [src/i18n/en.js](../src/i18n/en.js), [src/styles/modals.css](../src/styles/modals.css).

## Doğrulama
- Yeni testler: `tests/fix64PhaseATableAndStoryBar.test.mjs` (`4/4` pass) + `tests/tableStyle.test.mjs` (`100%` pass).
- Tam paket: `501` toplam test (`497` pass, `0` fail, `4` skipped), `OVER700: []`, `I18N_SYNC: true 608 608`.
