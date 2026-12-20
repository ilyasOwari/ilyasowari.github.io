# fix116 — Düzenle İlk Açılış / İptal "Sayfa Yanıt Vermiyor" Donması ve Modal Arka Plan Molası

- **Tarih / Saat:** 2026-12-17 00:04 (Yerel)
- **Ajan / Oturum:** Antigravity (RÖTUŞ / `1-21.pdf` takip oturumu)

## Kullanıcının Hedefi & Bildirilen Sorun
- `1-21.pdf` Sayfa 3'te düz bir metin bloğunda **"Düzenle"** (özellikle ilk tıklamada) açılıp **"İptal"** dendiğinde modal kapanmıyor ve Chrome **"Sayfa Yanıt Vermiyor"** uyarısı vererek ana iş parçacığında 15–25 saniye kilitleniyordu.
- Ayrıca girişte ve **"Hızlı dönüştür (Yüksek RAM)"** onay penceresi açıkken arayüz kasılıyordu.

## Tespit Edilen Kök Sebepler
1. **`src/ui/modals/ae/aeVerify.js:27-30` (`srcPageOf`) — LRU önbellek tahliyesiyle tüm PDF'i senkron yeniden analiz etme döngüsü (asıl "Sayfa Yanıt Vermiyor" sebebi):**
   - `srcPageOf(app, an)` fonksiyonu `(s.pages || []).find((p) => p.srcIndex != null && s.analysis(p.srcIndex) === an)` çağrısı yapıyordu.
   - `Session.analyses` en fazla `ANALYSIS_CACHE_MAX = 10` sayfa tutan bir LRU önbelleğidir. `s.pages` 0'dan taranırken önbellekte olmayan her sayfa için `s.analysis(p.srcIndex)` **senkron** `analyzePage()` çalıştırıp en eski önbellek girdilerini atıyordu.
   - Arka plan analizi/kuyruk veya `srcPageOf`'un kendisi hedef sayfanın `an` nesnesini 10'luk önbellekten düşürdüğünde (11+ sayfalarda matematiksel olarak %100 kesin, Sayfa 3'te ise arka plan analizi sürerken sıkça), hedef sayfaya gelindiğinde `s.analysis(srcIndex)` yeni bir nesne döndürüp `=== an` karşılaştırmasında `false` veriyor ve **tüm 21 sayfayı tek senkron döngüde kesintisiz yeniden ayrıştırıyordu** (`1-21.pdf`: Node'da `12.5s`, Chrome'da `15–25s` tam kilitlenme).
   - Ayrıca `setupAeVerify` içindeki `idle()` geri çağrısı başında `alive()` kontrolü yapılmadığı için kullanıcı **İptal**'e bassa bile 600ms sonra doğrulama tetiklenip sayfayı donduruyordu.
2. **`src/core/session.js:201` — Yanlış modal CSS seçicisi (`.modal-backdrop` vs `.modal-back`):**
   - `src/ui/common/modal.js` modal arka planını `.modal-back` sınıfıyla oluşturuyor; `fix115` içinde yanlışlıkla `.modal-backdrop` kontrol edildiği için `analyzeAllInBackground` ne **Düzenle** ne de **Hızlı dönüştür** onay penceresi açıkken duraklatılabiliyordu.
3. **`src/app/storyQueue.js` — Modallar açıkken Story kuyruğunun durmaması:**
   - `StoryQueue` yalnızca `setUiPaused` çağrıldığında duruyordu; **Düzenle** veya diğer `.modal-back` pencereleri açıkken kuyruk / `autoTrickle` arka planda çalışmaya devam ediyordu.
4. **`src/engines/segmentation/watermarks.js` (`extractOuterFrames`) — Küçük vektör yollarında gereksiz `O(N²)` tarama:**
   - `isRuledTableFrame`, `inLines` ve `panelBorder` kontrolleri alan/yükseklik eşiğinden önce çalışıyordu; 8.607 grafikli `1-21.pdf` P08 sayfasında gereksiz yere `1227ms` harcıyordu.

## Yapılan Değişiklikler
- `src/ui/modals/ae/aeVerify.js`:
  - `srcPageOf(app, an, pageHint)` doğrudan `st.page` ipucunu kullanır; yedek aramada **yalnız salt-okunur `s.analyses.get(p.srcIndex) === an`** bakar (`s.analysis(...)` asla çağrılmaz).
  - `pageRaster`, `lineImage` ve `verifySection` fonksiyonlarına `st.page` iletildi.
  - `alive()` kontrolüne `!st.closed` eklendi ve `idle()` başı ile `await pageRaster` sonrası erken çıkış eklendi.
- `src/core/session.js`:
  - `analyzeAllInBackground` içindeki `.modal-backdrop` seçicisi gerçek sınıf olan `.modal-back` olarak düzeltildi.
- `src/app/storyQueue.js`:
  - `_isUiBlocked()` eklendi (`this.uiPaused` veya DOM'da `.modal-back` varsa `true`); `_waitWhileUiPaused`, `_canTrickle`, `_makeYieldHook` ve `_drain` buna bağlandı.
  - `cancel()` ve `reset()` sırasında bekleyen `_uiPauseWaiters` temizlenip çözüldü.
- `src/engines/segmentation/watermarks.js`:
  - `extractOuterFrames` döngüsünün başına birebir eşdeğer erken çıkış (`if (area < pageArea * 0.04 || h < minFrameH) continue;`) eklendi (`1-21.pdf` P08 `5636ms → 4377ms`, blok sayısı birebir `223`).
- `tests/fix116AeVerifyFreezeAndModalPause.test.mjs`:
  - `aeVerify` salt-okunur önbellek/canlılık, `session.js` `.modal-back` duraklatma ve `StoryQueue` modal/cancel davranışı için 3 regresyon testi eklendi.

## Çalıştırılan Testler ve Sonuçlar
- `node --test tests/*.test.mjs`: **657 test — 650 geçti, 0 hata, 7 skip** (`duration_ms: 190378ms`).
- `1-21.pdf` P08 profili: `5636ms → 4377ms` (`-1259ms`, `blocks=223` korundu).

## Kalan Notlar / Sonraki Adım
- Kullanıcı canlı olarak `1-21.pdf` Sayfa 3 ve diğer sayfalarda ilk **Düzenle** açılışı / **İptal** ile **Hızlı dönüştür** onay penceresini doğrulayacak.
