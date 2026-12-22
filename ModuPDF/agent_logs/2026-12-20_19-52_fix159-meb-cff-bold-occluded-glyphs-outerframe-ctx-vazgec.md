# 2026-12-20 19:52 — `fix159`: CFF Hatalı Kalın Font Tespiti, Örtülü Gizli Metin Sızıntısı, Seçili Çerçeve Sağ Tık Menüsü ve "Tek hücre yap - Vazgeç"

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** 2026-12-20 19:52
- **Ajan / Oturum:** Antigravity (`fix159`)

## (b) Kullanıcı Hedefi ve Çözülen Sorunlar
1. `Düzenle`'deki **Tek hücre yap - İptal** buton metninin **Tek hücre yap - Vazgeç** yapılması.
2. `MEB İNGİLİZCE SORULAR.pdf` Sayfa 1'de normal/ince görünen `1 - Friendship / 2 - Teen Life / 3 - In the kitchen / ünitelerini kapsamaktadır.` satırlarının `Düzenle`'de yanlışlıkla **Kalın (Bold)** algılanıp yalnızca düzenlenen 4. satırın kalın çıkması.
3. `MEB İNGİLİZCE SORULAR.pdf` Sayfa 1'de üstteki başlık bloğu (`T.C. MİLLÎ EĞİTİM BAKANLIĞI...`) taşındığında üst kısmında gömülü/silinemeyen `"İNGİLİZCE"` metninin belirmesi.
4. `School_Rules_Worksheet.pdf` dosyasındaki seçili kart çerçevesinin sol kenarında sağ tık menüsü açılırken sağ boş iç alanında sağ tıklayınca boş sayfa menüsünün açılması.

## (c) Kök Nedenler
1. **Tek hücre yap iptal etiketi (`aeAdjacentMerge.js`):** İptal butonu genel `t('cancel')` ("İptal") anahtarını kullanıyordu.
2. **CFF değişken/ikame fontlarda hatalı kalın tespiti (`fonts.js` + `richStyle.js`):** Adobe PDF dışa aktarımında CFF (`FontFile3`) fontların `BaseFont` adı (`SATKBE+Aptos-Black`) ve `FontWeight` değeri (`900`) yanlış etiketlenirken gerçek CFF dikey gövde kalınlığı `StemV = 88` (standart Regular), `FontFamily` ağırlıksız (`IWHXT X+ Aptos`) ve `ForceBold` kapalıydı. `fonts.js` ad kaynaklı `weight >= 600` değerini hiç kontrol etmiyor, `richStyle.js` ise `fontIsBold` içinde `baseFont` regex'iyle `info.style.weight`'i eziyordu.
3. **Örtülü (`_occluded`) gliflerin taşınan bloğa sızması (`partBuilder.js` + `glyphLayer.js` + `pageView.js`):** `atoms.js` beyaz kapak dikdörtgeninin altında kalan 129 glifi (`"İNGİLİZCE"` dahil) zaten `g._occluded = true` ile işaretleyip düzenlenebilir metinden çıkarıyordu; ancak hem `partBuilder.js` (`textPred.removeGlyph`) hem de canlı SVG glif katmanı (`glyphLayer.js` `assignGlyphs`) `g._occluded` kontrolünü atladığı için blok taşınınca alttaki gizli metin üst katmana çıkıyordu.
4. **Seçili `_outerFrame` iç alanında sağ tık (`interactionHelpers.js`):** `isHollowFrameInterior` boş çerçeve içini tıklama geçişi için atladığından, zaten seçili tek bir `_outerFrame` bloğunun sağ boş iç alanına sağ tıklayınca `blockEl === null` oluyor; `inMultiSelectionBounds` ise yalnızca `sel.ids.size >= 2` koşulunu kontrol ettiği için boş sayfa menüsü açılıyordu.

## (d) Değiştirilen Dosyalar
- `src/ui/modals/ae/aeAdjacentMerge.js`: `cancelBtn.textContent` `t('cancel')` → `t('mergeCellConfirmNo')` ("Vazgeç" / EN "Cancel").
- `src/engines/pdf/fonts.js`: `programType === 'cff'` + `stemV ∈ (0, 95]` + `ForceBold` kapalı + ağırlıksız `FontFamily` + kalın `os2Weight`/`inkDensity` olmayan durumlarda hatalı kalın etiketli CFF fontların gerçek ağırlığı `400` olarak çözüldü (gerçek kalın CFF `Brevia-BlackItalic` `StemV=196`, `FiraSans-SemiBold` `StemV=144` ve tüm TrueType kalın fontlar korundu).
- `src/engines/text/richStyle.js`: `fontIsBold`, sayısal `info.style.weight` mevcutsa doğrudan ona güvenir (yalnızca `style.weight` yoksa ad regex'ine düşer).
- `src/engines/export/partBuilder.js`: `textPred.removeGlyph` içine `|| g._occluded` eklendi.
- `src/ui/workspace/glyphLayer.js` & `src/ui/workspace/pageView.js`: `makeOccludedRecTest` eklendi ve `assignGlyphs` örtülü glif kayıtlarını (aynı konumda görünür glif yoksa) tamamen atlar.
- `src/ui/workspace/interactionHelpers.js`: `inMultiSelectionBounds` artık `sel.ids.size >= 1` için de çalışır; böylece zaten seçili `_outerFrame` kartının boş iç alanına sağ tıklamak veya tablette uzun basmak seçili bloğun menüsünü açar.
- `tests/fix159.test.mjs`: Tüm 4 düzeltme için birim + gerçek `MEB` S1 PDF + `<= 750` satır ve `tr.js`/`en.js` 1:1 testleri eklendi.

## (e) Çalıştırılan Testler ve Sonuçlar
- `node --test tests/fix159.test.mjs tests/fix149.test.mjs tests/fix150.test.mjs tests/fix151.test.mjs tests/fix133AdjacentMergeCell.test.mjs tests/fix125.test.mjs tests/fix124.test.mjs` → **23/23 geçti, 0 hata**
- `node --test tests/*.test.mjs` → **917/924 geçti, 0 hata, 7 atlandı**
- Satır sınırı (`<= 750`): tüm değiştirilen dosyalar sınır içinde (`pageView.js` 747, `aeAdjacentMerge.js` 715, `partBuilder.js` 632, `fonts.js` 393, `richStyle.js` 165, `glyphLayer.js` 165, `interactionHelpers.js` 85).

## (f) Kalan Bilinen Konular / Sonraki Adım
- Kullanıcı isterse önceki Mıknatıs atlama/üzerinden geçme kaldırma değişikliği uygulanabilir.
