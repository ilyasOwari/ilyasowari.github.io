# fix78 — Düzenlenebilir Çubuğu Görünürlük + Otomatik Gizleme & Faz 2 (Seviye 1.5 Saf Piksel Story Web Worker)
- **Timestamp:** 2026-12-13 22:15 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Story Mod olmayan PDF'lerde (veya yalnızca kapak gibi tek sayfası Story olan PDF'lerde) `"Düzenlenebilir"` kutusunun en başta hiç görünmemesi (anlık yanıp sönmemesi).
  2. Çok sayfalı Story Mod belgelerinde tüm sayfalar dönüşümü bitirince `"Düzenlenebilir"` kutusunun otomatik olarak gizlenmesi; soldaki `SAYFALAR` panelinden yeni bir Story PDF eklendiğinde tekrar çıkıp o da bitince yeniden gizlenmesi.
  3. **Faz 2 (Seviye 1.5 — Saf Piksel Web Worker):** `pdf-lib` / `workDoc` kopyalamadan (sıfır ekstra PDF RAM yüküyle) Story Mod'un en ağır piksel işlemlerini (kağıt saydamlaştırma flood-fill, `keepShapesOpaque`, `splitPieces` şekil-ada bölme ve `OffscreenCanvas.convertToBlob` PNG/JPEG ada kodlama) ayrı CPU çekirdeğindeki bir Web Worker'a taşımak.
- **Root Cause:**
  1. `StoryQueue.getState()` toplam sayacı henüz sınıflandırılmamış (`_targetTier` atanmamış) sayfaları da dahil ediyordu; bu yüzden `storyConvertBar.js` başlangıçta kısa süreliğine `0/28` veya `1/1` gibi değerlerle görünür olup sonra kapanabiliyordu.
  2. `storyConvertBar.js` tüm Story sayfaları bittiğinde (`storyRemaining === 0`) çubuğu açık bırakmaya devam ediyordu.
  3. `fileImport.js` `SAYFALAR` üzerinden yeni PDF eklendiğinde `analyzeAllInBackground()`'u koridor callback'i olmadan çağırıyor ve eklenen tüm sayfaları koridor ayırımı yapmadan `storyQueue.enqueuePages()`'e gönderiyordu.
  4. `storyConvert.js` Pass 3 (`base`) ve Pass 3b (`frames`) piksel döngüleri (`makeExteriorPaperTransparent`, `keepShapesOpaque`, `splitPieces`, ada PNG/JPEG kodlama) hâlâ ana UI thread'inde koşuyordu.
- **Changes Made:**
  - `src/app/storyQueue.js` — `getState()` yalnız kesin Story sayfalarını (`_targetTier === 'flatBg' || _storyConverted || storyPending`) sayan `storyTotal`, `storyDone`, `storyRemaining` alanlarını hesaplar; `defaultConvertPage` sayfa `_targetTier` bilgisini işler.
  - `src/ui/modals/storyConvertBar.js` — Görünürlük kuralı `const showable = storyTotal >= 2 && storyRemaining > 0;` olarak sıkılaştırıldı: Story olmayan / tek sayfalı Story PDF'lerde hiç görünmez, çok sayfalı Story PDF tüm sayfaları bitirince otomatik gizlenir.
  - `src/core/session.js` — `analyzeAllInBackground` isteğe bağlı `onlyIds` filtresi alarak sonradan eklenen PDF'lerde yalnızca yeni sayfaları analiz eder.
  - `src/engines/story/pageModes.js` & `src/app/fileImport.js` — Ortak `startBackgroundCorridorAnalysis` çıkarıldı; `SAYFALAR` ile yeni PDF eklendiğinde yalnız yeni sayfalar sınıflandırılır, yeni Story sayfaları varsa `storyBar` otomatik yeniden gösterilir ve bitince tekrar gizlenir (modüler PDF eklenince asla açılmaz).
  - `src/engines/story/storyPixelWorker.js` (yeni, 118 satır) — Sıfır DOM / sıfır `pdf-lib` bağımlılıklı saf ESM Web Worker: `processBase` ve `processFrames` görevlerinde `makeExteriorPaperTransparent`, `keepShapesOpaque`, `splitPieces` ve `OffscreenCanvas.convertToBlob` ada/arka plan kodlamasını CPU çekirdek #2'de çalıştırır, `seg.labels.buffer`'ı zero-copy `Transferable` olarak geri gönderir.
  - `src/engines/story/storyPixelBridge.js` (yeni, 108 satır) — Tek yeniden kullanılabilir Worker köprüsü, `stripPlanLayerForWorker` (`src` referanslarını ayıklayıp `objs`, `groups`, `apart`, `merge` alanlarını 1:1 korur), zero-copy `rgba.buffer` transferi ve Node.js / desteklenmeyen ortamlarda `null` fallback.
  - `src/engines/story/storyConvert.js` — Pass 3 ve Pass 3b piksel katmanlarını `runPixelLayerInWorker` ile Worker'a devreder; Worker yoksa veya hata verirse `if (!rgba.byteLength)` korumasıyla ana thread asenkron fallback'e sorunsuz döner.
  - `tests/fix78Faz2PixelWorkerAndAutoHideBar.test.mjs`, `tests/fix77PdfWorkerSidebarAndHideSingleBar.test.mjs`, `tests/feedback5Fixes.test.mjs` — Yeni doğrulama ve güncellenmiş regresyon testleri.
- **Verification & Results:**
  - `node --check src/engines/story/storyPixelWorker.js` + `storyPixelBridge.js` — OK.
  - `fix78` + `fix77` + `feedback5Fixes` — `15/15` passed.
  - Tam paket (`node --test tests/*.test.mjs`) — `550` test (`546` geçti, `0` hata, `4` skip).
  - `OVER700: []`, `I18N_SYNC: true (TR: 683, EN: 683)`.
- **Next / Open Items:** Kullanıcı tarayıcıda gerçek çok sayfalı Story ve Modüler PDF'lerde akıcılık, RAM ve `"Düzenlenebilir"` otomatik gizleme/yeniden açılma davranışını test edecek.
