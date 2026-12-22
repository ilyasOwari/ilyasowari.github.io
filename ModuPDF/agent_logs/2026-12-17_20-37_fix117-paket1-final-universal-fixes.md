# fix117 — Paket 1: FİNAL PDF'leri Evrensel Düzeltmeleri

- **Tarih / Saat:** 2026-12-17 20:37 (Yerel)
- **Ajan / Oturum:** Antigravity (FİNAL klasörü Paket 1 uygulaması)

## Kullanıcının Hedefi & Çözülen Sorunlar
`F:\İndirilenler\FİNAL` içindeki kritik görsel, etkileşim ve koridor sınıflandırma hataları evrensel kurallarla giderildi:
1. **`5.jpg`, `6.jpg`, `7.jpg`, `8.jpg`, `10.jpg` (`8th Grade`) & `DİĞER #3` (`6-sinif-olcut-revize`):** Sayfada blokların arkasından / taşındığında altından turuncu, lacivert veya gri dikdörtgen çıkması.
2. **`DİĞER #2` (Story mod hazırlanırken `Düzenle -> Uygula` donması):** Arka plan Story kuyruğu çalışırken `Uygula`ya basınca modalın takılı kalması.
3. **`DİĞER #1` (`Dosya ekle` → `"invalid page request"`):** PDF eklerken/birleştirirken `workDoc` / `pdfjs` senkron kayması ve arka plan render yarışı.
4. **`DİĞER #8` (`5C aile davet` çift QR kod):** QR kodu taşıyınca altından birebir aynı ikinci kopyasının çıkması.
5. **`DİĞER #10` (`Öğrenci Bilgi formu.pdf`):** Metinlerin tamamı bileşik vektör eğrisi (outlined text) olduğu halde Görsel Mod yerine Modüler açılıp düzenlenememesi.
6. **`4.jpg` (`Enpara` ekstresi):** Arkadaki tek soluk filigran görseli yüzünden temiz banka ekstresinin Story moduna düşüp üst şeridi ve `"Harcamalar ve yansıyan taksitler"` başlığını kaybetmesi.
7. **`DİĞER #4b` (`DEVLET Hastanesi.pdf`):** `HASTA KAYIT` / `HEMŞİRE BANKOSU` tabelalarının solundaki siyah vektör ikonların Story modda düz beyaz kutuyla örtülmesi.
8. **`14.jpg` (`8.2 Worksheet` S.3):** Pembe şeritteki 10 kelimenin tamamen kaybolup geriye sadece `▪` işaretlerinin kalması.

## Tespit Edilen Kök Sebepler ve Yapılan Değişiklikler
- **`src/engines/render/pixels.js` (`pageNaturalColor`):** Sadece dış %3–4 kenar bantlarını örneklemek yerine sayfa gövdesinin tamamını (`%5..%95`) örnekler; gövdenin en az `%18`'i saf beyaza yakınsa (`>= 245`) doğrudan `[255, 255, 255]` döner. Renkli üst/alt bantlı beyaz ders kitapları artık turuncu/lacivert kâğıt sanılmaz.
- **`src/ui/workspace/pageView.js`:**
  - `drawBase(..., clean=true)` içinde dokunulmamış `b._diagram` blokları için `baseRaster` üstüne opak `natural` (gri) dikdörtgen basılması kaldırıldı (`!isPartIdentity(b, part)` yeterli).
  - `paintBlock` içinde başka bir bloğun üstüne binen (`overlapsOtherSrc`) saf `kind: 'text'` parçaları şeffaf (`tp = true`) çizilir (`8th Grade` S.1 `UNIT` arkasındaki gri kutu kalktı).
- **`src/ui/modals/ae/aeToolbar.js` & `src/engines/render/preview.js`:**
  - `applyBtn.onclick` içindeki gereksiz `await ready;` kaldırıldı; `Uygula` artık kapanırken atılacak sahne önizleme kanvaslarının `StoryQueue` arkasında bitmesini beklemez.
  - `acquireRenderSlot(priority)` eklendi; etkileşimli renderlar kuyruğun önüne (`unshift`), arka plan Story renderları arkaya alınır.
- **`src/core/session.js`, `src/app/fileImport.js`, `src/ui/workspace/rasterCache.js`, `src/ui/sidebar/sidebar.js`:**
  - `Session.appendPdf` hata/uyuşmazlık durumunda eklenen sayfaları `workDoc`'tan geri alır (rollback) ve `nextPdfjs.numPages` doğrulaması yapar.
  - `fileImport.mergeFiles` birleştirme sırasında `StoryQueue`'yu duraklatır ve in-flight işlerin bitmesini bekler.
  - `rasterCache.js` ve `sidebar.js` `getPage(srcIndex + 1)` öncesinde `numPages` sınır kontrolü yapar.
- **`src/engines/segmentation/diagramIslands.js`:** Bir diyagram adası (`ub`) ayrıldığında içine sıkı oturan beyaz arka plan yamaları (`boxIn(ub, g.b, 3)` ve `area <= 1.08×`) da `usedGfxSet`'e dahil edilerek `clusterAtoms`'ın altta ikinci bir kopya QR bloğu üretmesi engellendi.
- **`src/engines/story/pageModes.js` (`detectSafePatchSignals`):** Tekil harf yollarına ek olarak bileşik yollardaki (`nSub >= 3`) toplam alt-yol ve eğri sayıları ölçülür (`visibleGlyphs < 40 && realWordCount <= 4 && compoundOutlinedSubpaths >= 450 && compoundOutlinedCurves >= 1200` → `safePatch / outlinedText`).
- **`src/engines/pdf/detectStoryDoc.js` (`analyzeVisualLayers`):** `bgItems` içindeki tek filigran görselinin üstünde opak beyaz kartlar (`rgb >= 246`, `paintSeq` daha sonra) duruyorsa ve sayfada renkli dolgu/şeffaflık/dönük metin yoksa bu temiz belge `flatBg` yerine `modular` kalır.
- **`src/engines/story/storyConvert.js`:** Eşleşen vektör kutu (`m.enc`) içinde ayrı bir ikon/grafik (`gw >= 6 && gh >= 6 && area >= 40`, ince alt-çizgi ve dış çerçeve hariç) varsa kutu düz vektörle değiştirilmez (`m.enc = null`); ikon ve çerçeve görsel olarak korunur, metin üstte canlı kalır.
- **`src/engines/render/glyphCapture.js` & `src/engines/render/glyphGeom.js`:** `pdf.js`'in boşluk/emoji fontlarından ürettiği koordinatsız tek `"Z"` glif yolları yakalamada ve `glyphRuns` birleştirmesinde elenir; böylece Chrome SVG ayrıştırıcısı `d="ZM..."` yüzünden tüm satırı/bloğu görünmez bırakmaz (`8.2 Worksheet` S.3).

## Çalıştırılan Testler ve Sonuçlar
- Yeni regresyon testleri: `tests/fix117Paket1FinalFixes.test.mjs` (`6/6` geçti).
- Gerçek FİNAL PDF doğrulamaları: `5C` QR grafik bloğu `2 → 1`, `Öğrenci Bilgi formu` S.1 & S.2 `modular → safePatch (outlinedText)`, `Enpara` `flatBg → modular (clean)`.
- Tam birim test paketi (`node --test tests/*.test.mjs`): **663 test — 656 geçti, 0 hata, 7 skip** (`duration_ms: 191149ms`).

## Sonraki Adım
- Kullanıcının onayıyla **Paket 2** (Düzenle & Story ince düzeltmeleri: `2.jpg`, `12.jpg`, `9.jpg`, `15.jpg`, `16.jpg`, `DİĞER #6`, `3.jpg`, `1.png`, `11.jpg`, `13.jpg`, `8.jpg` sağ) uygulanacak; ardından **Paket 3**'ün detayları konuşulacak.
