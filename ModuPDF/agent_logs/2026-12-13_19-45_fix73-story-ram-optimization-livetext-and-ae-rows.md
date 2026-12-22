# 2026-12-13 19:45 — fix73: Story Mode RAM Optimizasyonu, Canlı SVG Metin Z-Katmanı Sabitlemesi ve "Düzenle" Yan Yana Hücre Düzeni

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** `2026-12-13 19:45` (Yerel, `UTC+3`)
- **Ajan / Oturum:** Antigravity (`fix73`)
- **Çalışma Dizini:** `f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari`

## (b) Kullanıcının Hedefi ve Çözülen Problemler
1. `STORY_RAM_OPTIMIZATION_HANDOFF.md` içerisindeki 5 görevin teknik doğruluğunu inceleyip uygulamak ve büyük çok sayfalı renkli çalışma kâğıtlarında (~60+ sayfa Story / Canva PDF) ~3.5 GB'a tırmanan RAM kullanımını görsel kalite, canlı düzenlenebilirlik, `Öncesi / Sonrası` veya `Ctrl+Z` davranışından ödün vermeden ~400–700 MB bandına çekmek.
2. Kod tabanının genel mimari hazırlığını denetlemek, tespit edilen ek bellek/işlev hatalarını düzeltmek; **canlı SVG metinlerin her zaman en üst katmanda kalmasını** (taranmış görseller hariç) ve **blokların birbirine karışmamasını** güvenceye almak.
3. `"Düzenle"` penceresinde her şeyin alt alta sıralanmasını objektif olarak değerlendirmek ve sayfada yatayda belirgin boşlukla yan yana duran bağımsız metin bloklarının `"Düzenle"` içinde de yan yana (`.te-row.te-cells`) görünmesini sağlamak (tabloları, birleşik `C)`/`D)` alıştırmalarını ve 2 sütunlu dikey listeleri bozmadan).

## (c) Tespit Edilen Kök Sebepler
1. **pdf.js Sayfa Önbelleği ve Yetim Canvas Sızıntıları:** `storyGlyphs.js` (`liftGroupGlyphs`) dışında `rasterCache.js`, `sidebar.js` (100 küçük resimde 100 sayfanın tamamının operatör listesini RAM'de tutuyordu), `scanRegionOps.js`, `aeVerify.js` ve `pdfPagePickerModal.js` de `pg.cleanup()` çağırmıyordu. Ayrıca `storyPixels.js` (`cropIslandPngDataUrl`), `sidebar.js` ve `ocrScan.js` geçici `<canvas>` bitmap'lerini `width = 0; height = 0` ile sıfırlamıyordu; `storyConvert.js` ise Pass 3 bitene kadar Pass 1'in 27 MB `png1` RGBA dizisini ve `g._recs` geçici kayıtlarını tutuyordu.
2. **Dönüşmüş Story Sayfalarında Gereksiz Çift Tam Sayfa Tuval (~64 MB/sayfa):** `storyBaseWipe` ile zemini tamamen temizlenmiş ve tüm görselleri PNG adalarına + canlı SVG metne taşınmış Story sayfalarında `PageView.render()` hâlâ 3× DPR `orig` ve `clean` tam sayfa raster'ları üretiyordu. `Öncesi / Sonrası` (`beforeAfter.js`) zaten kendi `orig` tuvalini isteğe bağlı üretiyor.
3. **Sınırsız `Session.analyses` Önbelleği ve Tüm Sayfaları Açılışta Dönüştürme:** `Session.analyses` her sayfanın tüm ham glif/grafik atomlarını sonsuza dek bellekte tutuyordu; `initDocumentCorridors` ise açılışta tüm `flatBg` sayfalarını arka arkaya kuyruğa sokuyordu. Üstelik `pageModes.js` `s.isStoryDoc = true` bayrağını hiç set etmediği için kaydırma anındaki `onNavigate` tetikleyicisi devreye giremiyordu ve `main.js:156` yanlışlıkla `storyQueue.state()` (`getState()` yerine) çağırıyordu.
4. **Canlı SVG Metin Z-Katmanı Boşlukları:**
   - `PageView.syncBlocks()` içinde `isPureLiveText` yalnızca `p.kind === 'text'` kontrolü yapıyordu; `Düzenle -> Uygula` sonrası `p.kind === 'obj', p.obj === 'text'` olan düzenlenmiş canlı metin blokları `zTier = 1`'e düşüp görsel/kutuların altında kalabiliyordu.
   - `workspace.css` içinde `.page .blocks { z-index: 5 }` tüm blokları tek yığın bağlamına (stacking context) hapsettiği için `ghost-bg` (`z-index: 0`) bile `.page-glyphs` (sayfa glif SVG katmanı) üstüne çıkabiliyordu.
5. **`"Düzenle"` Yan Yana Sıralama Engelleri:**
   - `areaEditor.js` içindeki `rowSpan(s)`, `s.model.lines` boş olduğunda (Story Mode `inserted` metinleri ve `addedText` bloklarının tamamında) genişliği `20pt`, yüksekliği `12pt` sabit varsayıyordu; gerçek `o.x, o.y, o.w, o.h` kullanılmıyordu.
   - `areaEditorObjects.js` (`sortSectionsByRowBand`), `cols.count < 2` olduğunda blok gruplarını yalnız `y0`'a göre sıralıyordu; sağdaki konuşma balonu soldakinden `4–6pt` yukarıdaysa sağdaki balon başa geçiyor ve `x0` sıralaması bozuluyordu.
   - Farklı `groupId`'ye sahip iki tekil yan yana blok her koşulda alt alta kırılıyordu.

## (d) Değiştirilen Dosyalar ve Yapılan Değişiklikler
- `src/engines/story/storyGlyphs.js`: `liftGroupGlyphs` içinde `renderPage` `try/finally` bloğuna alındı; `c.width = 0; c.height = 0` ve `pg.cleanup()` garanti edildi.
- `src/ui/workspace/rasterCache.js`, `src/ui/sidebar/sidebar.js`, `src/engines/image/scanRegionOps.js`, `src/ui/modals/ae/aeVerify.js`, `src/ui/modals/pdfPagePickerModal.js`: Tüm `pdfjsDoc.getPage()` çağrılarına `try/finally` `pg.cleanup()` eklendi; `sidebar.js` küçük resim geçici canvas'ı sıfırlandı.
- `src/app/ocrScan.js`: `cropWordDataUrl` ve `tesseractPageWords` (~72 MB Sauvola tuvali) geçici canvas'ları `finally` içinde sıfırlandı.
- `src/engines/story/storyPixels.js`, `src/engines/story/storyConvert.js`: `cropIslandPngDataUrl` içinde `toDataURL` sonrası geçici ada canvas'ı `0×0` yapıldı; `storyConvertPage` içinde `png1 = null` erken serbest bırakıldı ve dönüş öncesi `delete g._recs` eklendi.
- `src/ui/workspace/pageViewHelpers.js` *(yeni yardımcı modül)* & `src/ui/workspace/pageView.js`:
  - `isWipedStoryPage`, `paintWipedStoryBase`, `snapshotPageView` ve `shouldDropBlankCanvas` ayrılarak `pageView.js` ~668 satıra indirildi.
  - Dönüşmüş (`storyBaseWipe`) Story sayfalarında tam sayfa `rasters.get` ve `renderCleanPage` atlanıp `2×2` beyaz `this.base` (kullanıcı silgisi varsa hafif 1× taban) kullanıldı.
  - `syncBlocks()` içinde `isTextPart` (`p.kind === 'text' || p.obj === 'text'`) ile 5 kademeli `zTier` (`4`: saf canlı metin, `3`: kutulu/karma canlı metin, `2`: vektör kutu, `1`: görsel/`_storyVisual`, `0`: arka plan/hayalet, `6`: `_scanCutout`) sabitlendi.
- `src/styles/workspace.css`: `.page .blocks` üzerindeki `z-index: 5` yığın tuzağı kaldırıldı ve `.page .page-glyphs { z-index: 2; pointer-events: none; }` eklendi.
- `src/ui/workspace/scanFillBar.js`: `2×2` Story tabanında halka renk örneklemesi otomatik `composeRegion` yedek yoluna bağlandı ve geçici canvas sıfırlandı.
- `src/core/session.js`: `ANALYSIS_CACHE_MAX = 10` LRU sınırı, `clearSourceForms(oldAn)` temizliği ve `evictAnalysis(srcIndex)` eklendi.
- `src/engines/story/pageModes.js`, `src/app/storyQueue.js`, `src/main.js`:
  - `initDocumentCorridors` `flatBg` sayfalarda `s.isStoryDoc = true` işaretler; açılışta yalnız açık sayfa + 1 sonraki komşu sayfayı dönüştürür, kalanları `storyPending = true` bırakır.
  - Kullanıcı sayfaya kaydırdığında (`main.js` -> `storyQueue.onNavigate`) hedef sayfa + 1 komşu sayfa anında dönüştürülür; üst çubuktaki `"Tüm sayfaları dönüştür"` (`enqueueAll`) istendiğinde kalan tüm sayfaları dönüştürür.
  - Dönüşümü biten Story sayfasının `Session.analyses` kaydı `evictAnalysis` ile boşaltılır.
  - `main.js:156` `storyQueue.getState()` yazım hatası ve `v.orig === null` seçim kontrolü düzeltildi.
- `src/ui/modals/areaEditorObjects.js`, `src/ui/modals/areaEditor.js`:
  - `sortSectionsByRowBand` tek sütunlu seçimlerde yatay satır bantlarındaki grupları soldan sağa (`x0`) sıralar.
  - `rowSpan(s)` gerçek nesne kutusunu (`o.x, o.y, o.w, o.h`) okur; yatayda belirgin boşlukla (`>= 10pt`) ayrılmış ve aynı Y bandını paylaşan kompakt tekil bloklar (`<= 4` satır, `<= 160` karakter) `"Düzenle"` içinde yan yana dizilir ve metin sığması için modal otomatik genişler (`st.wideModal = true`). Çok parçalı tablolar (`C)`/`D)`) ve 2 sütunlu dikey listeler tam izole kalır.
- `tests/fix73StoryModeRamOptimization.test.mjs` *(yeni test dosyası)*: 6 kapsamlı regresyon testi eklendi.

## (e) Çalıştırılan Testler ve Sonuçlar
- `node --test tests/auditAndNewFixes.test.mjs tests/storyQueue.test.mjs tests/fix73StoryModeRamOptimization.test.mjs` → **18/18 geçti (0 hata)**.
- `node --test tests/*.test.mjs` → **534 test: 527 geçti, 0 hata, 7 atlandı** (yalnızca yerel makinede bulunmayan opsiyonel PDF fixture testleri).
- Satır ve dil kontrolü: `OVER700: []` (700 satırı aşan dosya yok), `I18N_SYNC: true (683 / 683 anahtar)`.

## (f) Kalan Bilinen Durumlar / Sonraki Adım
- Gerçek tarayıcıda 60+ sayfalık renkli çalışma kâğıdı PDF'inde Görev Yöneticisi üzerinden sekme bellek tüketimi ve sayfa kaydırma akıcılığı kullanıcı tarafından doğrulanabilir.
