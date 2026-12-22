# fix147 — Katman (Öne Getir / En Öne / Arkaya Gönder / En Arkaya) Metin Üstüne Çıkabilme

**Tarih:** 2026-12-19 03:38  
**Kapsam:** Evrensel (ekran önizleme, seçim taslağı ve PDF dışa aktarım)

## Kök Neden
1. `pageView.js`, metin bloklarına sabit `zTier = 4`, görsellere `zTier = 1` veriyordu; kullanıcı bir görsele sağ tıklayıp **Katman → Öne getir / En öne** dese bile görsel yalnızca seçiliyken (`zIndex: 15`) üstte görünüyor, seçim kalkınca `zIndex: 1`'e düşerek tekrar metnin arkasına kaçıyordu.
2. `reorderBlocksLayer` (`blockOps.js`) yalnızca `page.blocks` dizi sırasına bakıyordu; görsel zaten dizinin sonunda ama metinden düşük `zTier`'deyse işlem hiç değişiklik yapmıyordu.
3. PDF dışa aktarımda (`pageComposer.js` / `inserted.js`) `draws` ve `insFront` ayrı katmanlar olarak çizildiği için kullanıcının katman sırası ekranla birebir eşleşmiyordu.

## Uygulanan Değişiklikler
- **`src/model/blockOps.js`:** `defaultBlockZTier`, `effectiveBlockZTier` ve `sortBlocksByLayer` eklendi. Varsayılan olarak canlı metinler (`4`) görsellerin (`1`) üstünde kalır; `reorderBlocksLayer` artık gerçek görsel katman sırasına (`sortBlocksByLayer`) göre 1 adım (`forward`/`backward`) veya uçlara (`front`/`back`) taşır ve bloğa açık `b.zLayer` damgalar (tek `Ctrl+Z` ve otomatik kayıtla uyumlu).
- **`src/ui/workspace/pageView.js`:** `zTier` hesabı `b.zLayer` değerine öncelik verir; `textSpillOrder()` açıkça öne getirilmiş blokların önüne geçmez.
- **`src/ui/workspace/selOutline.js`:** Açıkça öne getirilmiş bloklar (`zTier >= 4`) veya görsel olarak altında kalmış metinler üzerinde hayalet taslak çizilmez.
- **`src/model/blockState.js`:** `isPartChanged` `Number.isFinite(block.zLayer)` kontrolü eklenerek dokunulmamış orijinal PDF blokları da katman değiştirince temel akıştan çıkarılıp doğru sırada çizilir.
- **`src/engines/export/inserted.js` & `src/engines/export/pageComposer.js`:** `drawInsertedBlock` dışa açıldı ve `composePage` tüm blokları (`changedParts` + `inserted`) ekranla birebir aynı `sortBlocksByLayer` sırasıyla tek döngüde çizer; altındaki bir katman bloğuyla çakışan dokunulmamış temel parçalar da doğru sırada yeniden çizilir.
- **`tests/fix147LayerBringFrontOverText.test.mjs`:** Varsayılan metin önceliği, adım adım ve uç katman geçişleri ile PDF dışa aktarım sırası doğrulandı.

## Doğrulama
- `node --test tests/fix147LayerBringFrontOverText.test.mjs tests/uxFixesBatch.test.mjs tests/resizeBg.test.mjs tests/fix56Phase4VectorAndHiDpiCutouts.test.mjs tests/fix62BlankPageImageMode.test.mjs tests/fix73StoryModeRamOptimization.test.mjs tests/fix74SelOutlineTextSketch.test.mjs tests/bugFixes.test.mjs tests/phase1.test.mjs` → **66/66 geçti**.
