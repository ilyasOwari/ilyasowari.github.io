# fix77: Tek Sayfalık Story Çubuğunu Gizleme, Kenar Çubuğu Fırtınasını Durdurma, Ortak PDFWorker ve Kaydırma Duyarlı Arka Plan Analizi
- **Timestamp:** 2026-12-13 22:02 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Tek sayfa Story Mod (veya Story olmayan) belgelerde gereksiz `"Düzenlenebilir 1/1"` çubuğunun çıkmaması.
  2. Hâlâ görülen 3.3 GB RAM sıçramasının ve ciddi açılış/kaydırma kasmasının gerçek kök nedenlerini bulup ortadan kaldırmak.
- **Root Cause Found (Browser/Renderer Layer):**
  1. **Kenar Çubuğu 100-Sayfa Paralel Render Fırtınası (`src/ui/sidebar/sidebar.js:339`):** `sidebar.sync()` açılışta belgedeki **tüm** sayfaların `initialThumb()` çizimini aynı anda sınırsız paralel olarak tetikliyordu (28–100 sayfanın tüm görselleri aynı anda `pdf.js` içine çözülüp CPU+RAM'i kilitliyordu!).
  2. **Her `openPdfjs` Çağrısında Yeni `PDFWorker` İzolatı (`src/engines/render/pdfjs.js:13`):** `renderPartPreview`, `renderCleanPage`, `renderStoryLayerCanvas` her çağrıldığında ortak `worker` verilmediği için onlarca yeni `pdf.worker.min.mjs` Web Worker izolatı (her biri ~40–60 MB native RAM!) doğup birikiyordu.
  3. **`analyzeAllInBackground` Kaydırmada Duraklamıyordu (`src/core/session.js:180`):** 28–100 sayfa için senkron `analyzePage` (`100–300 ms`/sayfa) kaydırma sırasında durmadan arka arkaya çalışıp ciddi kasma üretiyordu.
- **Changes Made:**
  - `src/ui/modals/storyConvertBar.js` — `totalConvertible <= 1 && !state.running` durumunda `"Düzenlenebilir"` çubuğu otomatik gizlenir (`1/1` kalabalığı kalktı).
  - `src/ui/sidebar/sidebar.js` — `IntersectionObserver` + 1-at-a-time `_drainThumbQueue()` + kaydırma duraklatması (`interactionGate.isBusy`) + yeni belgede observer temizliği eklendi.
  - `src/engines/render/pdfjs.js`, `src/engines/render/preview.js` — Tek paylaşımlı `PDFWorker` (`getSharedWorker()`) ve `MAX_CONCURRENT_RENDERS = 2` sınırı eklendi.
  - `src/core/session.js`, `src/engines/story/pageModes.js` — `analyzeAllInBackground` kaydırma/etkileşim sırasında (`isPaused`) otomatik duraklar ve sayfalar arasında `48 ms` nefes bırakır.
  - `tests/fix77PdfWorkerSidebarAndHideSingleBar.test.mjs`, `tests/fix75GlassmorphicRightDock.test.mjs` — Yeni doğrulama testleri eklendi.
- **Verification & Results:**
  - `node --test tests/fix77... tests/fix76... tests/fix75... tests/fix73...` — `17/17` passed, `OVER700: []`.
