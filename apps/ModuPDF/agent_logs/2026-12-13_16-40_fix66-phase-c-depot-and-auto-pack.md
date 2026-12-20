# fix66 (Faz C): Sağ DEPO Paneli + Başlıklı ve %85 Kurallı Otomatik Yerleştirme

**Tarih:** 2026-12-13 16:40  
**Kapsam:** Faz C (DEPO havuzu, önizleme, çift tık / sürükle-bırak, `"Depola"` / `"Depoya ekle"` kısayolları ve tek `Ctrl+Z` ile boş sayfalara otomatik yerleştirme).

## Değişiklikler
1. **DEPO Veri Deposu ve Sıfırlama Kuralı:**
   - [src/core/depotStore.js](../src/core/depotStore.js): Blok/soru kartları, seçim tikleri, abonelik bildirimleri ve temizleme mantığı.
   - [src/main.js](../src/main.js): Yalnızca sıfırdan `"Aç"` (`openBytes`) veya giriş ekranına dönüşte (`showWelcome`) `resetDepot()` çağrılır; `"SAYFALAR"` üzerinden yeni PDF eklenirken (`fileImport.js`) DEPO korunur.
2. **Otomatik Yerleştirme Motoru (`packDepotItems`):**
   - [src/core/depotPacker.js](../src/core/depotPacker.js):
     - Sayfa üst düzeni: `Normal sayfa yapısı` | `İlk sayfada üst boşluk` | `Tüm sayfalarda üst boşluk`.
     - İsteğe bağlı sayfaya ortalı kalın başlık (`Standart 14pt` | `Büyük 18pt` | `Çok Büyük 24pt`).
     - Bloklar arası boşluk: `Sıkı` | `Normal` | `Çözüm boşluklu`.
     - **Kesin `"Sayfaya sığdır (en az %85)"` kuralı:** Yalnızca `Sıkı` modda etkindir; önce `%100` dener, yalnızca toplam sayfa sayısını gerçekten azaltabiliyorsa `%85..99` arasında sayfa kurtaran **en büyük tekdüze ölçeği** ikili aramayla seçer (boşuna küçültme yok, bloklar arası punto farkı yok).
     - Sütun düzeni: `Otomatik` | `Tek sütun` | `İki sütun` (sol sütun yukarıdan aşağı, ardından sağ sütun) + 2 sütun kullanılan sayfalarda isteğe bağlı ortalı ince dikey ayırıcı çizgi.
3. **Arayüz, Kısayollar ve Komutlar:**
   - [src/ui/workspace/depotPanel.js](../src/ui/workspace/depotPanel.js) & [src/styles/depot.css](../src/styles/depot.css) & [index.html](../index.html): Sağ kenarda Story `"Düzenlenebilir"` kutusunun altında (`top: 140px; right: 16px`) katlanabilir `DEPO (N)` paneli; tıkla büyük önizleme, çift tıkla sayfaya bırak, sürükleyip sayfadaki tam konuma bırak, seçili kartları otomatik yerleştir.
   - [src/ui/modals/depotPackModal.js](../src/ui/modals/depotPackModal.js): Canlı tek satır özet (`6 blok → 1 sayfa (2 sütun, %93 ölçek)`) ile yerleştirme modalı.
   - [src/app/depotCommands.js](../src/app/depotCommands.js): Tek `commitMulti` adımıyla (tek `Ctrl+Z`) yeni boş sayfalara yerleştirme, yerel PDF parçalarında `from: srcIndex` koruma ve görsel `imageStore` eşlemesi.
   - [src/ui/workspace/floatingToolbar.js](../src/ui/workspace/floatingToolbar.js) & [src/ui/workspace/contextMenu.js](../src/ui/workspace/contextMenu.js): Tekli/çoklu yüzen araç çubuğuna `"Depola"`, sağ tık menüsüne `"Depoya ekle"` eklendi.
   - [src/i18n/tr.js](../src/i18n/tr.js) & [src/i18n/en.js](../src/i18n/en.js): 45 yeni TR/EN anahtarı 1:1 senkronlandı.

## Doğrulama
- Yeni testler: `tests/fix66PhaseCDepotAndAutoPack.test.mjs` (`5/5` pass) + `tests/step1Ux.test.mjs` (`addToDepot` güncellendi, `100%` pass).
- Tam paket: `510` toplam test (`506` pass, `0` fail, `4` skipped), `OVER700: []`, `I18N_SYNC: true 653 653`.
