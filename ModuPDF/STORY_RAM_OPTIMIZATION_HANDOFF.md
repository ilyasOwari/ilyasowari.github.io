# Story Mod RAM Optimizasyonu — AI Agent Uygulama Yönergesi

## 0. Zorunlu Çalışma Kuralları
- **Çalışma Klasörü (SADECE BU DİZİN):** `f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari`
  - **ASLA** `d:\Owari Apps\PDF Flow by Owari` dizinine dokunma!
- **Evrensel Kurallar:** Belgeye, sayfaya veya belirli bir metne özel (`if (text === ...)` vb.) kod kesinlikle yazma. Yalnızca evrensel mimari düzeltmeler yap.
- **Sınırlar:**
  - `vendor/`, `node_modules/`, `agent_logs/`, `*.min.js` hariç **hiçbir `.js/.mjs/.css/.html` dosyası 700 satırı geçemez** (`OVER700: []`).
  - `src/i18n/tr.js` ve `src/i18n/en.js` anahtarları birebir senkron kalmalı (`I18N_SYNC: true`).
  - Değişiklikten önce `AGENTS.md` ve `agent_logs/INDEX.md` (son kayıt `fix72`) okunmalı; işlem bitince yeni log dosyası eklenip `agent_logs/INDEX.md` güncellenmelidir.

---

## 1. Sorunun Özeti ve Hedef
Story Mod'da çok sayfalı/görsel ağırlıklı PDF'lerde RAM kullanımı **3.5 GB** seviyelerine çıkıyor.
**Temel prensip:** Bir Story sayfası dönüştürülüp bölümleri (`page.blocks` + `ImageStore`) çıkarıldıktan sonra bellekte **yalnızca tespit edilmiş sonuç** kalmalı; dönüştürme sırasındaki ham `pdf.js` sayfa verileri, geçici `<canvas>` nesneleri, ham PDF operatör analiz ağaçları (`session.analyses`) ve üstü zaten beyaza silinen tam sayfa raster'lar RAM'de tutulmamalıdır.

**Hedef:** Story Mod RAM kullanımını **3.5 GB → ~400–700 MB** bandına indirmek (görsel kaliteyi, düzenlenebilirliği ve `Öncesi / Sonrası` veya `Ctrl+Z` özelliklerini hiç bozmadan).

---

## 2. Uygulanacak 5 Somut Görev (Öncelik Sırasıyla)

### Görev 1 — `pdf.js` Sayfa Bellek Sızıntısını Kapat (`src/engines/story/storyGlyphs.js`)
- **Sorun:** `liftGroupGlyphs` (`src/engines/story/storyGlyphs.js:8-26`) içinde `const pg = await session.pdfjs.getPage(page.srcIndex + 1);` çağrılıyor ama `pg.cleanup()` **hiç çağrılmıyor**. `pdf.js` dönüştürülen her sayfanın çözülmüş yüksek çözünürlüklü görsellerini ve font tablolarını RAM'de tutmaya devam ediyor (~1 GB+).
- **Yapılacak:**
  - `pg` alındıktan sonra `renderPage` çağrısını `try { ... } finally { try { pg.cleanup(); } catch { /* ignore */ } }` içine al.
  - Ayrıca `src/ui/workspace/rasterCache.js` ve `src/ui/sidebar/sidebar.js` içinde `pdfjs.getPage(...)` çağrılan diğer yerleri de kontrol et; `pg.cleanup()` eksik olan tüm yerlere ekle (not: `rasterCache.js` zaten `renderPage` sonrası temizlik yapmıyorsa orada da `pg.cleanup()` eklenmeli).

### Görev 2 — Geçici Ada `<canvas>` Belleklerini Sıfırla (`src/engines/story/storyPixels.js`)
- **Sorun:** `cropIslandPngDataUrl` (`src/engines/story/storyPixels.js:166-196`) sayfadaki her görsel parça için (20–50 parça/sayfa) yeni `<canvas>` oluşturup `canvas.toDataURL(...)` döndürüyor ama tuvali serbest bırakmıyor (~300–600 MB yetim GPU/Skia tuvali).
- **Yapılacak:**
  - `dataUrl` üretildikten hemen sonra `canvas.width = 0; canvas.height = 0;` çalıştırıp sonra `return dataUrl;` yap (testlerde sahte `createCanvas` nesnesi geçilebileceği için güvenli şekilde sıfırla).
  - `src/engines/story/storyConvert.js` içinde `png1 = null;` yaparak Pass 3 başlamadan önce Pass 1'in ham RGBA `Uint8ClampedArray` tamponunu da erken serbest bırak.

### Görev 3 — Dönüştürülmüş Story Sayfasında Boşa `orig` + `clean` Tam Sayfa Raster Çizmeyi Durdur (`src/ui/workspace/pageView.js`)
- **Sorun:** `PageView.render()` (`src/ui/workspace/pageView.js:213-250`) içinde `page._storyConverted === true` ve `storyBaseWipe: true` olan (yani arka planı tamamen beyaza silinip tüm görsellerini `inserted` blok olarak çizen) Story sayfaları için bile:
  1. `this.app.rasters.get(page, scale, false)` (~32 MB tam sayfa raster) ve
  2. `pageHasBackgroundUnderBlocks(an, page)` `true` döndüğü için `this.app.rasters.get(page, scale, 'clean')` (ikinci bir ~32 MB tam sayfa raster + `renderCleanPage` PDF klonlama!)
  çalıştırılıp hemen üstü beyaza boyanıyor (+64 MB/sayfa israf + yavaşlık).
- **Yapılacak:**
  - `pageView.js` içinde `const isWipedStory = !!(page._storyConverted && (page.erase || []).some((e) => e && e.storyBaseWipe));` kontrolü ekle.
  - `isWipedStory === true` ise:
    - `rasters.get(...)` ve `pageHasBackgroundUnderBlocks(...)` çağrılarını **tamamen atla**!
    - `this.base` tuvalini küçük/temiz beyaz zemin olarak çiz (veya `1×1` beyaz + CSS `width/height: 100%` — sayfa beyaz görünür, 0 MB raster!), `this.orig = null`, `this._pageGlyphs = null`.
    - Doğrudan `this.syncBlocks(null, scale, token, false)` çağır (Story bloklarının tamamı `inserted` metin/görsel blokları olduğu için `orig` rasterına ihtiyaçları yoktur!).
    - **Önemli kontrol:** `src/ui/workspace/beforeAfter.js` (`Öncesi / Sonrası`) ve `src/main.js:257` (`if (v && v.orig && v.orig.width > 0)`) gibi yerlerin `v.orig === null` durumunda sorunsuz çalıştığından emin ol (`beforeAfter.js` zaten basılı tutulunca anlık `rasters.get` çağırır; `main.js:257` içinde Story sayfası `v.render(true)` veya `v.syncBlocks(null, v.scale, v.token)` ile güncellenebilmeli).
    - **Dikkat:** `src/ui/workspace/pageView.js` şu an **698 satır**! 700 satır limitini aşmamak için gerekirse yardımcı fonksiyonu ayrı modüle al veya sadeleştir.

### Görev 4 — `session.analyses` İçin LRU Bellek Sınırı ve Dönüştürülmüş Story Analizini Serbest Bırakma (`src/core/session.js`, `src/app/storyQueue.js`)
- **Sorun:** `session.analyses` (`src/core/session.js:23, 139-146`) sınırsız bir `Map`. Story/Canva PDF'lerde sayfa başına `an` (`an.rec` + `an.interp.items` + `an.interp.glyphs` + `an.atoms`) **15–30 MB** V8 heap tüketir; 50–100 sayfada **1–1.5 GB** birikir.
- **Yapılacak:**
  - `Session` içinde `analyses` için LRU sınır ekle (ör. `ANALYSIS_CACHE_MAX = 10` sayfa). `analysis(srcIndex)` okunduğunda ilgili anahtarı en yeniye taşı (`delete` + `set`), sınır aşılırsa en eski `srcIndex`'i `clearSourceForms(oldAn)` çağırarak sil (`Map`'ten düşür).
  - Ayrıca `storyQueue.js` içinde bir sayfa Story'ye dönüştürülüp `_finishConvertedPage(page, view)` tamamlandığında, o sayfanın artık ağır ham `an` ağacına ihtiyacı kalmadığı için `session.evictAnalysis(page.srcIndex)` (ve `clearSourceForms`) çağır!
  - `session.analysis(srcIndex)` tembel (lazy) olduğu için, ileride kullanıcı o sayfayı sıfırlarsa veya dışa aktarımda gerekirse otomatik ve şeffaf biçimde yeniden hesaplanır — sıfır işlev kaybı!

### Görev 5 — Açılışta Tüm 100 Sayfayı Değil, Akıllı İsteğe Bağlı Dönüştürme (`src/engines/story/pageModes.js`, `src/app/storyQueue.js`, `src/core/session.js`)
- **Sorun:** `initDocumentCorridors` (`src/engines/story/pageModes.js:472-481`) belge açılır açılmaz `analyzeAllInBackground` ile **bütün sayfaları** analiz edip her Story sayfasını `storyQueue.enqueuePages([pg.id])` ile arka planda otomatik dönüştürüyor. Kullanıcı sadece ilk 2 sayfaya baksa bile 50–100 sayfanın tamamı PNG/JPEG ve SVG yollarıyla RAM'e doluyor.
- **Yapılacak:**
  - Story belgelerinde açılışta yalnızca **açık olan sayfa + sonraki 1 sayfa** otomatik dönüştürülsün.
  - Kullanıcı başka bir sayfaya kaydırdığında veya tıkladığında `storyQueue.onNavigate(pageId)` / `convertOnDemand(pageId)` zaten mevcut; ilgili sayfa (+ istersen hemen sonraki 1 sayfa) anında dönüştürülsün ve dönüştürülürken sayfa üzerinde mevcut `"Hazırlanıyor…"` rozeti görünsün.
  - Sağ üstteki `"Düzenlenebilir"` çubuğundaki **`"Tüm sayfaları dönüştür"`** (`queue.enqueueAll()`) ve aralık/sayfa seçimi butonları aynen çalışmaya devam etsin (isteyen tek tıkla tüm belgeyi yine dönüştürebilsin).
  - **Not:** `analyzeAllInBackground` içinde her sayfa sınıflandırıldıktan sonra (eğer o sayfa açık değilse) LRU sınırı sayesinde eski analizler otomatik temizleneceği için sınıflandırma taraması da RAM şişirmeyecektir.

---

## 3. Doğrulama ve Test Kriterleri
1. Yeni bir regresyon test dosyası ekle (`tests/fix73StoryModeRamOptimization.test.mjs`):
   - `storyGlyphs.js` `liftGroupGlyphs` sonrası `pg.cleanup()` çağrıldığını doğrula.
   - `storyPixels.js` `cropIslandPngDataUrl` sonrası geçici tuvalin `width === 0 && height === 0` sıfırlandığını doğrula.
   - `Session.analyses` LRU sınırının (`<= 10`) aşılmadığını ve `evictAnalysis` sonrası yeniden çağrıldığında şeffaf biçimde çalıştığını doğrula.
   - `pageView.js` dönüştürülmüş `storyBaseWipe` sayfasında `rasters.get` / `renderCleanPage` çağrılmadığını doğrula.
   - Açılışta tüm sayfaların körü körüne `enqueuePages` ile dönüştürülmediğini, `convertOnDemand` ve `enqueueAll()` akışlarının çalıştığını doğrula.
2. Tüm proje testlerini çalıştır:
   ```powershell
   Set-Location "f:\İndirilenler\PDF-Flow-v5.2\PDF Flow by Owari"
   node --test tests/*.test.mjs
   ```
   **Beklenen:** `0` hata.
3. 700 satır ve i18n senkron kontrolünü çalıştır:
   - `OVER700: []`
   - `I18N_SYNC: true`
4. `agent_logs/` altına tarih-saat damgalı `fix73` kaydı ekle ve `agent_logs/INDEX.md` tablosuna satır olarak işle.
