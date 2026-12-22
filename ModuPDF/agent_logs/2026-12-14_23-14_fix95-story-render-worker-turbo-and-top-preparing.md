# 2026-12-14 23:14 — fix95: OffscreenCanvas Story Render Worker Havuzu, `objectsPerTick` 60× Hızlandırma, "Hızlı dönüştür (Yüksek RAM)" ve Üstte "Sayfa hazırlanıyor…" Rozeti

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** `2026-12-14 23:14` (Yerel, `UTC+3`)
- **Ajan / Oturum:** Antigravity (`fix95`)
- **Çalışma Dizini:** `f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari`

## (b) Kullanıcının Hedefi ve Çözülen Problemler
1. Ağır çok sayfalı Story PDF'lerinde (`ortaokulkasim2026.pdf`, 98.4 MB, 48 sayfa) katman/metin/balon mimarisine hiç dokunmadan gerçek çok-çekirdekli hızlandırma sağlamak.
2. Sağ üstteki `Düzenlenebilir` kartının altına yıldırım emojisi olmadan **"Hızlı dönüştür (Yüksek RAM)"** butonu ve tıklandığında gerçek Worker farkına göre hesaplanmış kısa **"İşlem süresince RAM kullanımını yaklaşık %60-90 artırır, devam edilsin mi?"** onay penceresi eklemek; hızlı modda bekleme sürelerini sıfırlamak ve işlem bittiğinde ekstra Worker'ları kapatıp belleği geri vermek.
3. Varsayılan modda da boşta arka plan beklemesini `650 ms` → `200 ms`'ye çekmek ve 1 arka plan Render Worker ile arayüz takılmasını bitirmek.
4. **"Sayfa hazırlanıyor…"** uyarısını sayfanın tam ortası yerine **üst kısmında** (ve kaydırmada görünür alanda sticky) konumlandırmak.

## (c) Tespit Edilen Kök Sebepler
1. **`pdf-lib` `objectsPerTick = 50` gizli uykusu:** `preview.js` (`createStoryPageRenderer.renderBatch`) geçici PDF kaydederken varsayılan `objectsPerTick = 50` nedeniyle ~5.062 dolaylı nesneli bir sayfada ~102 kez `setTimeout(0)` bekliyordu (`3.088 ms` uyku; `objectsPerTick: Infinity` ile gerçek CPU süresi yalnızca **`51.9 ms`** — **60× hızlanma**).
2. **Ana thread `pdf.js` darboğazı:** `createStoryPageRenderer` görsel katmanlarını ana iş parçacığında tek `sharedWorker` ve `enterRenderMode` kilidi üzerinden çiziyordu; bu yüzden hem ana iş parçacığı meşgul oluyor hem de çoklu sayfa paralelliği gerçek CPU çekirdeklerine dağılamıyordu.
3. **Ortalı `.page-preparing` rozeti:** `.page-preparing` dikeyde ortalandığı (`align-items: center`) için sayfanın üst kısmına bakan kullanıcı aşağı kaydırmadıkça rozeti göremiyordu.

## (d) Değiştirilen / Eklenen Dosyalar
- `src/engines/story/storyRenderWorker.js` *(yeni)*: `OffscreenCanvas` + `pdf.js` (`OffscreenWorkerCanvasFactory` sınıfı) ile metinsiz Story katmanlarını arka plan OS iş parçacığında çizer, RGBA tamponlarını kopyasız (`Transferable`) döndürür ve geçici canvas + `pg.cleanup()` + `pdf.destroy()` temizliğini garanti eder.
- `src/engines/story/storyRenderBridge.js` *(yeni)*: 1..3 boyutlu `storyRenderWorker` havuzu; hızlı mod bittiğinde veya iptal edildiğinde boşta kalan Worker'ları `terminate()` ederek RAM'i işletim sistemine anında iade eder. Desteklenmeyen ortamda veya herhangi bir hatada `null` dönerek ana-thread yoluna otomatik düşer.
- `src/engines/render/preview.js`: `createStoryPageRenderer.renderBatch` içinde `doc.save({ useObjectStreams: false, objectsPerTick: Infinity })` ve `renderPdfSpecsInWorker` entegrasyonu yapıldı.
- `src/engines/story/storyScheduler.js`: `trickleDelayMs` yüksek donanımda `650 → 200 ms`, orta donanımda `1050 → 420 ms`, düşük donanımda `1600 → 900 ms` olarak güncellendi.
- `src/app/storyQueue.js`: `enqueueAllFast()` eklendi (0 ms bekleme, 0 ms etkileşim duraklaması, 2–3 paralel Render + Pixel Worker; tamamlandığında veya `cancel()`/`reset()` çağrıldığında otomatik `fastMode = false` ve Worker havuzu küçültme/temizleme).
- `src/ui/modals/storyConvertBar.js`, `src/i18n/tr.js`, `src/i18n/en.js`: `"Hızlı dönüştür (Yüksek RAM)"` (`data-testid="story-bar-turbo"`) butonu ve kısa `askTurboConfirm()` onay penceresi eklendi.
- `src/styles/workspace.css`: `.sb-bar-turbo` buton stili eklendi; `.page-preparing` (`align-items: flex-start; padding-top: 32px;`) ve `.pp-badge` (`position: sticky; top: 18px;`) sayfanın üst kısmına alındı.
- `tests/fix95FastRenderWorkerAndTopPreparing.test.mjs` *(yeni)*: 4 kapsamlı birim testi eklendi.

## (e) Çalıştırılan Testler ve Sonuçlar
- `node --test tests/fix95FastRenderWorkerAndTopPreparing.test.mjs` → **4/4 geçti (0 hata)**.
- Tam birim test paketi (`node --test tests/*.test.mjs`) → **609 test: 602 geçti, 0 hata, 7 skip**.
- `OVER700: []`, `I18N_SYNC: true (714 / 714)`.

## (f) Kalan Bilinen Durumlar / Sonraki Adım
- Tarayıcıda `Ctrl+F5` ile yenileyip `6af96ff2c0ddd811936690_ortaokulkasim2026.pdf` üzerinde hem normal açılış akıcılığı hem de `Düzenlenebilir` → **"Hızlı dönüştür (Yüksek RAM)"** hızı doğrulanabilir.
