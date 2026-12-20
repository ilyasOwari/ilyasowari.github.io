# fix122 — Canlı Kontrol 6 Görsel & Düzenle Düzeltmesi

- **Tarih / Saat:** 2026-12-18 00:48 (Europe/Istanbul, UTC+3)
- **Kapsam:** Owari'nin canlı kontrolde bildirdiği 6 görsel/arayüz hatasının genel kurallarla giderilmesi ve headless Chromium'da doğrulanması.

## Yapılan Düzeltmeler
1. **Kirli beyaz / açık gri sayfa zemini (`src/engines/render/pixels.js`):** `sampleNaturalColorFromPixels` eklendi; yalnızca gerçek saf beyaz (`>=253`) pikseller `#FFFFFF` sayılıyor, `#F5F6F6` gibi açık gri/krem zeminler kendi gerçek örnekleme rengini koruyor (blok taşındığında beyaz iz kalmıyor).
2. **Kart gölgesinin ayrı katman çıkması (`src/engines/segmentation/watermarks.js`):** `extractOuterFrames` içindeki `isTranslucentBgWash` kuralına opak kart gölgesi koruması (`isCardDropShadow`) eklendi; bir kartın arkasındaki yarı saydam gölge dikdörtgeni artık bağımsız `_outerFrame` bloğu üretmiyor.
3. **Düzenle'de alt dekoratif bandın metnin önüne geçmesi (`src/core/areaObjects.js`):** Çok parçalı kartlarda kart genişliğindeki dekoratif bantların (`isCardSpanningBand`) tek bir metin kümesine koparılması engellendi ve salt metin nesnelerinin (`keep.length === 0`) her zaman grafik taşıyan nesnelerin üstünde sıralanması (`textTier`) sağlandı.
4. **Düzenle üst/alt simge (`x²` / `x₂`) ikonları (`src/ui/modals/richToolbar.js`, `src/styles/modals.css`):** Flex ortalamanın `vertical-align` davranışını ezmemesi için etiket `<span class="rt-v-lbl">` içine alındı ve `B/I/U` ile uyumlu puntoda belirgin dikey kaydırma verildi.
5. **İki katmanlı konturlu metinler (`src/engines/segmentation/atoms.js`, `src/engines/segmentation/watermarks.js`, `src/engines/text/applyEdit.js`, `src/core/areaObjects.js`, `src/engines/story/storyHelpers.js`):** Aynı konuma boyanan koyu kontur/gölge alt kopyaları (`dedupCoLocatedOutlineGlyphs`) üstteki renkli metin glifine tek katman olarak emildi; aynı konumdaki kopyaların `textFreq` ile yanlışlıkla filigran sayılması ve konturlu parlak metinlerin `isPaleText` tarafından filigran olarak koparılması engellendi; Hikâye modunda `storyOutlineStroke` kalınlığı `0.085` yapıldı.
6. **Görsel + metin Düzenle penceresi (%50/%50 bölünme ve daha geniş görünüm) (`src/ui/modals/ae/aeToolbar.js`, `src/styles/modals.css`):** Blok görseli ile metin birlikte açıldığında her zaman büyütülmüş (`1480×940`, `94vh`) ve tam `%50 / %50` bölünmüş görünüm kullanılıyor; salt metin Düzenle penceresi (`.ae-textonly`) değiştirilmedi.

## Doğrulama
- Headless Chromium görsel doğrulaması: `6th Grade Student's Book Revision - Kopya.pdf` s.1, `8.2 Worksheet.pdf` s.4 (Düzenle + salt metin Düzenle), `ELT_ARENA.pdf` s.14 (yerinde ve 40pt kaydırılmış) & s.15.
- Yeni davranış testleri: `tests/fix122LiveCheckVisualFixes.test.mjs` (6/6 geçti).
