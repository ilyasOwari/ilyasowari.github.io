# fix157 — 3 sn Hazırlanıyor Duraklaması, 10+ Sayfa Eko/İzolasyon ve Önceki/Sonraki Sayfaya Gönder Düzeltmeleri

- **Tarih / Saat:** 2026-12-20 19:08
- **Oturum / Ajan:** Antigravity (ModuPDF v1.0)

## 1. Kullanıcının Hedefleri ve Çözülen Sorunlar
1. **"Hazırlanıyor…" menüsü 3 saniye duraklasın, normal gezinme/tıklama asla duraksatmasın:**
   - `"Hazırlanıyor…"` kartına tıklayınca arka plan dönüşümü 3 saniye duraklayıp menünün ve `"Hızlı dönüştür"` düğmesinin kasmadan açılmasını sağlar; bunun dışında sayfada gezerken veya tıklarken dönüşüm hiç duraksatılmaz.
2. **10 sayfaya kadar standart hız, 10+ sayfada eko tempo + aktif sayfa izolasyonu:**
   - İlk 10 sayfa ve kullanıcının elle gittiği sayfa standart hızda yüklenir.
   - 10 sayfadan sonra arka plan sayfaları 1,2 sn nefesli eko tempoya geçer; ekranda olmayan arka plan sayfaları dönüştüğünde gereksiz DOM/GPU çizimi (`view.render`) ve tüm belgeyi seri hâle getiren `scheduleSave()` tetiklenmez; aktif sürükleme/boyutlandırma (`.block.dragging, .block.resizing`) sırasında arka plan sayfa anlık nefes verir.
3. **"Önceki / Sonraki sayfaya gönder" — Sayfa değişmesin ve Sonraki sayfa aşağı itme düzelsin:**
   - `moveToPage` içindeki `this.goToPage(np.id)` kaldırıldı; kullanıcı bulunduğu sayfada sabit kalır, bildirim (`toast`) ile sonucunu görür.
   - `tryPlaceNext` içinde alt satırı varsayılan `m.bot` (`795.7 pt`) sınırının altında başlayan sayfalarda (`effBot`) yanlışlıkla boş sayfa açma, üst marj `topLim` (`24 pt`) denememe ve ince uzun dikey ayırıcı çizgilerin tüm satırları tek bloğa yapıştırması düzeltildi.

## 2. Yapılan Değişiklikler
- **[src/ui/modals/storyConvertBar.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/modals/storyConvertBar.js)** (241 satır): `STORY_BAR_MAX_PAUSE_MS = 3000`.
- **[src/app/storyQueue.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/app/storyQueue.js)** (546 satır):
  - `STORY_STANDARD_PAGES = 10`, `STORY_ECO_DELAY_MS = 1200`, `_isEcoBackground()`.
  - `_scheduleSlowTrickle` ve `_drain` içinden `interactionGate.waitUntilIdle` kaldırıldı (sayfada gezinme/tıklama duraklatması sıfır).
  - `_makeYieldHook` yalnızca aktif sürükleme/boyutlandırma (`.block.dragging, .block.resizing`) sırasında nefes verir.
  - `_finishConvertedPage` aktif-sayfa izolasyonu: ekran dışındaki (`!view.visible`) arka plan sayfalarında `view.render(true)` ve `scheduleSave()` atlanır.
- **[src/app/editCommands.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/app/editCommands.js)** (439 satır): `moveToPage` artık `goToPage` çağırmaz, mevcut sayfada kalır (`this.select(page, [])`) ve tüm durumlarda açık bildirim gösterir (`movedPrev` / `movedNext` / `movedCompacted*` / `movedBlank*`).
- **[src/core/pageOps.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/core/pageOps.js)** (383 satır): `isTallThinRule`, `effBot` / `effTop` ve `tryPlaceNext` `topLim` geri dönüşlü aşağı sıkıştırma düzeltmesi.
- **[src/i18n/tr.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/i18n/tr.js)** & **[src/i18n/en.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/i18n/en.js)**: `movedNext` ve `movedPrev` anahtarları 1:1 eklendi.
- **[tests/fix157.test.mjs](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/tests/fix157.test.mjs)** + **[tests/fix150Phase2PerfAndMemory.test.mjs](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/tests/fix150Phase2PerfAndMemory.test.mjs)**: Yeni testler eklendi ve `STORY_BAR_MAX_PAUSE_MS = 3000` güncellendi.

## 3. Test Sonuçları
- `tests/fix157.test.mjs` + `fix156/151/150Phase2/76/80/88/95/102/103/116`: **44/44 geçti, 0 hata** (`OVER750: []`, `I18N_SYNC: 1:1`).
