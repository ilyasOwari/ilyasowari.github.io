# 2026-12-15 22:12 — fix101: Sayfa 16 Gizli Taslak Metin Export Düzeltmesi, 30× Hızlı PDF Kaydetme ve Resmi `pdf.js` Çoklu-Worker Havuzu

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** `2026-12-15 22:12` (Yerel, `UTC+3`)
- **Ajan / Oturum:** Antigravity (`fix101`)
- **Çalışma Dizini:** `f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari`

## (b) Kullanıcının Hedefi ve Çözülen Problemler
1. `fix95`'teki bozuk DOM'suz `pdf.js` Worker'ının (`storyRenderWorker.js`) neden patladığını incelemek ve kırmadan/çökmeden Story dönüşümünü ve PDF dışa aktarmasını gerçek anlamda hızlandırmak.
2. `6af96ff2c0ddd811936690_ortaokulkasim2026.pdf` Sayfa 16'da `fix97` ile ekranda çözülen gömülü taslak başlığın (`"Peki Sıkı Durun, Asıl İlginç Bilgiye Gelelim!"`) dışa aktarmada (özellikle **Maksimum Sıkıştırma** çıktısında) kırmızı başlığın (`"Peki, şimdi ilginç bir bilgiye geçelim!"`) üstünde tekrar çıkmasını evrensel olarak çözmek.

## (c) Tespit Edilen Kök Sebepler
1. **`fix95` Worker çökmesi neden oldu?** `vendor/pdfjs/pdf.min.mjs`, Chrome içindeki bir Web Worker'da `typeof Worker !== 'undefined'` görünce kendi alt-Worker'ını başlatmak için `window.location.href` okuyor ve `ReferenceError: window is not defined` fırlatıyordu; üstüne `storyRenderBridge` `bytes.buffer`'ı transfer edip detach ettiği için ana-thread yedeği de çöküyordu.
2. **Sayfa 16 dışa aktarımında çift metin neden oldu?**
   - `pdfCompressMax.js` (`buildTextOverlay`) tüm görselleri `/PFBG` JPEG'ine indirip metin katmanını `removeGlyph: () => false` ile üstüne koyuyordu. Bu yüzden orijinal PDF'te mavi suluboya + krem kutu altında gömülü duran 80 taslak glifi (`paintSeq: 10..99`) `/PFBG` ve kırmızı başlığın **üstüne** diriliyordu (aynı sorun 48 sayfalık belgede Sayfa 1, 16, 18, 30, 38'de de mevcuttu).
   - `pageComposer.js` içinde `storyBaseWipe` olan düzenlenmiş Story sayfalarında `dropItem` sayfa sınırından taşan öğeleri bırakabiliyordu ve `removeGlyph` statik `g._occluded` kontrolü yapmıyordu.
3. **Dışa aktarma (export) neden çok yavaştı?**
   - `exporter.js`, `pdfCompressMax.js`, `pdfCompress.js`, `session.js` ve `fileImport.js` içindeki tüm `pdf-lib` `.save()` çağrılarında `objectsPerTick: Infinity` eksikti. 12.040 dolaylı nesneli `ortaokulkasim2026.pdf` dosyasında tek `doc.save()` **`7.249 ms` → `241 ms`** (**30× hızlanma**) düştü!
   - `appActions.js` içinde normal `Kaydet → PDF` (`save()`) ve `Kaydet → JPG` (`saveImages()`) `buildOutput(s)` çağrısında `{ skipUntouchedStory: true }` geçmiyordu; bu yüzden kullanıcı tek sayfa düzenlese bile arka planda dönüşmüş dokunulmamış 15–48 Story sayfasının tamamı baştan derlenip PNG/font gömülüyordu.
4. **Story dönüşümünde ekstra gereksiz yük:**
   - `pdfjs.js` tüm uygulama ve hızlı mod boyunca tek `sharedWorker` kullanıyordu; `preview.js` eşzamanlılığı 2'ye kilitliydi; `storyGlyphs.js` ise atılacak geçici tuvali `SCALE = 2` (2.0 MP) çiziyordu (oysa `glyphGeom.js` saf vektör `k = 1 / scale` hesabı yaptığı için `SCALE = 1` birebir aynı SVG yollarını 4× az pikselle üretir).

## (d) Değiştirilen Dosyalar ve Yapılan Değişiklikler
- `src/engines/export/pdfCompressMax.js`:
  - `buildTextOverlay` artık `removeGlyph: (g) => !!(g && g._occluded)` ile gizlenmiş glifleri atar ve `origRes` kaynağını korur.
  - 2-geçişli boru hattına evrensel `findSuspectOccludedGlyphs` + `markPixelOccludedGlyphs` (`storyOcclusion.js`) eklendi: şüpheli gömülü glifi olan sayfalarda (Sayfa 16 vb.) aynı geçici `srcDoc` içinde suspect-only katmanı `1.0×` çizilip piksel-kesin doğrulama yapılır ve gerçekten gizli glifler export'tan temizlenir.
  - Hem geçici `srcDoc.save` hem nihai `outDoc.save` çağrılarına `objectsPerTick: Infinity` eklendi.
- `src/engines/export/pageComposer.js`: `isStoryWipe` (`storyBaseWipe`) durumunda tüm orijinal gömülü glifler/öğeler temizlenir; ayrıca `g._occluded` her modda elenir.
- `src/engines/export/exporter.js`, `src/engines/export/pdfCompress.js`, `src/core/session.js`, `src/app/fileImport.js`: Tüm `pdf-lib` `.save(...)` çağrılarına `objectsPerTick: Infinity` eklendi.
- `src/app/appActions.js`: `save()` ve `saveImages()` içinde `buildOutput(s, { skipUntouchedStory: true })` kullanıldı.
- `src/engines/render/pdfjs.js`: Resmi `pdfjsLib.PDFWorker` 1..3 havuzu (`setPdfjsWorkerPoolSize`, `getPdfjsWorkerPoolSize`) eklendi; normal modda 1 paylaşımlı Worker, hızlı modda 3 resmi `pdf.worker.min.mjs` iş parçacığı çalışır ve iş bitince fazladan Worker'lar `active === 0` anında güvenle `destroy()` edilir.
- `src/engines/render/preview.js`: `setMaxConcurrentRenders` / `getMaxConcurrentRenders` eklendi (varsayılan `MAX_CONCURRENT_RENDERS = 2`, hızlı modda `3`).
- `src/engines/story/storyGlyphs.js`: `SCALE` `2` → `1` yapıldı (vektörel SVG harf yolları birebir korunur, atılan geçici piksel maliyeti 4× azalır).
- `src/app/storyQueue.js`: `setPdfjsWorkerPoolSize` ve `setMaxConcurrentRenders` hızlı mod yaşam döngüsüne bağlandı; `pauseForExport()` tüm paralel `activePromise` işlerini güvenle bekler.
- `tests/fix101ExportOcclusionAndSpeed.test.mjs` *(yeni)*: 3 kapsamlı test eklendi (sentetik + gerçek Sayfa 16 + Worker havuzu/export hız sabitleri).

## (e) Çalıştırılan Testler ve Sonuçlar
- `node --test tests/fix101ExportOcclusionAndSpeed.test.mjs tests/fix97StoryPixelOcclusion.test.mjs tests/fix95FastRenderWorkerAndTopPreparing.test.mjs tests/fix90SmaskBubbleAndMaxCompress.test.mjs tests/fix93FastStoryBatchAndMaxCompressUnfreeze.test.mjs tests/fix77PdfWorkerSidebarAndHideSingleBar.test.mjs` → **27/27 geçti (0 hata)**.
- Tam birim test paketi (`node --test tests/*.test.mjs`) → **622 test: 615 geçti, 0 hata, 7 skip**.
- `OVER700: []`, `I18N_SYNC: true (720 / 720)`.

## (f) Kalan Bilinen Durumlar / Sonraki Adım
- Tarayıcıda `Ctrl+F5` ile yenileyip Sayfa 16'nın hem normal `Kaydet → PDF` hem de `Maksimum Sıkıştırma` çıktısında tek temiz kırmızı başlıkla çıktığını ve export hız artışını doğrulayabilirsiniz.
