# fix83 — Düzenli Tablolarda Otomatik Boş Hücreler, PUA Onay İşareti Normalizasyonu ve Kutulu Çok Satır İç Genişlik

**Tarih:** 2026-12-13 23:18  
**Kapsam:** Evrensel kurallar — belge/sayfa/kelimeye özel hiçbir kural yok.

## Yapılan Değişiklikler

1. **Düzenli Çizgili Tablolarda Otomatik Düzenlenebilir Boş Hücreler + Sıfır Şişme / No-Op Uygula Koruması**
   - `src/engines/text/irregularTable.js` (`evaluateTableIrregularity`): Bütün iç kenarlıkları eksiksiz, `colSpan`/`rowSpan`, metin taşması ve hizasızlığı olmayan, her satır ve sütununda en az bir dolu hücre bulunan ve boşluk oranı `<= %65` olan tam düzenli matris/onay tabloları (`completeRegularGrid`) artık yalnızca `> %25` boş hücre yüzünden `irregular` (düzensiz) sayılmaz. Gerçek düzensiz tablolar (span, eksik çizgi, taşma, seyrek dekoratif ızgaralar) yine `irregular: true` olarak korunur.
   - `src/engines/text/textModelTables.js` (`extractGridTable`): Düzenli (`!irr.irregular`, `<= 120` slot) tablolarda metinsiz tek-span hücreler (`emptySlots`) döndürülür.
   - `src/engines/text/textModel.js` (`findClusters`): `grid.emptySlots` dizisi `out._emptyTableSlots` olarak iliştirilir.
   - `src/core/areaObjects.js` (`decomposePart`): `clusters._emptyTableSlots` için her boş hücreye tıklanabilir boş `addedText` (`_initEmptyCell: true`) hücresi üretilir; gövde referans glifi seçilirken harf/rakam içeren gerçek metin fontu (sembol fontu yerine) tercih edilir.
   - `src/engines/text/editSession.js` (`buildAddedTextModel`): Dar tablo sütunlarındaki boş hücrelerin genişliği `30 pt` tabanına zorlanmaz (`12 pt` + `cellRight` tavanı).
   - `src/ui/modals/ae/aeTableOps.js`: Dokunulmamış boş `addedText` hücreleri (`runs.length === 0`) `extraH` ve `textNeedWUi` hesaplarından atlanır; böylece boş hücreler satır yüksekliğini veya sütun genişliğini asla şişirmez.
   - `src/ui/modals/ae/aeToolbar.js`: Boş tablo hücreleri `Uygula` sırasında sıfır mürekkepli boş `edit` nesnesiyle korunur; hiçbir değişiklik yapılmadıysa `dirty === false` ile no-op çıkılır.

2. **Wingdings / Wingdings 2 / Symbol / ZapfDingbats / Webdings PUA Sembol Normalizasyonu ve Vektör Kutucuklar**
   - `src/engines/pdf/fonts.js` (`normalizeSymbolPua`): `info.fromUni` ters tablosu kurulmadan hemen önce Microsoft PUA sembol kodları (`\uF0FC`→`✓`, `\uF0FB`→`✗`, `\uF0FE`→`☑`, `\uF0FD`→`☒`, `\uF050`→`✓`, `\uF0A8`→`☐`, `\uF0B7`→`•`, ZapfDingbats `3/4/5/6/7/8` vb.) standart Unicode'a dönüştürülür. Böylece `"Düzenle"` içinde `□` yerine gerçek `✓` görünür ve orijinal PDF fontunun ters haritası (`fromUni`) `✓` karakterini orijinal glif koduna geri eşler. Normal Latin/Türkçe fontlara dokunulmaz.
   - `src/engines/text/vectorGlyphs.js`: `☐`, `☑`, `☒` karakterleri için vektör PDF çizim desteği eklendi (`✓` ve `✗` zaten mevcuttu).

3. **Kutulu (`container`) Çok Satırlı Metinlerde İç Kutu Genişliği (`innerRight`)**
   - `src/engines/text/textModel.js` (`buildTextModel`): Gerçek kompakt kutular (`!cell && cW < pageW * 0.88 && cH < pageH * 0.85`) içindeki çok satırlı metinler sağ tarafta görünür boşluk varsa kutunun iç sağ kenarına (`innerRight`) kadar genişleyebilir; ortalı (`center`) metinlerde merkez korunur. `obst` engel kontrolü kutu sınırlarını da tarayarak sağdaki metin/ikon/kutucuklara çarpmayı engeller. Kutusuz çok satırlı paragrafların (`fix46`) mevcut kilidi aynen korunur.

4. **Test Senkronizasyonu**
   - `tests/fix83EmptyTableCellsPuaCheckmarksAndBoxWidth.test.mjs` (6 yeni test).
   - `tests/fix57PolishAndMagnet.test.mjs` (`allShortSingle` → `allCompactCells`, fix82) ve `tests/storyConvert.test.mjs` (`magnet` varsayılan `true`, fix81) güncel davranışa senkronize edildi.

## Doğrulama
- Tam test paketi (`node --test tests/*.test.mjs`): **568 test** (`564` geçti, `0` hata, `4` atlandı) + güncellenen dosyalar doğrulandı (`42/42` geçti).
- `OVER700: []` (tüm dosyalar `<= 700` satır).
- `I18N_SYNC: true (684 / 684)`.
