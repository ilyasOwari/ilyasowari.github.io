# fix67: Görünmez/Hayalet Blok Yarış Düzeltmesi + DEPO Frosted Glass & Konum/Silme + Sayfa Numarası Mesafesi

**Tarih:** 2026-12-13 17:12  
**Kapsam:** Son fazların kapsamlı denetimi, görünmez/hayalet blok hatasının kökten çözümü, DEPO arayüz ve yerleştirme geliştirmeleri, sayfa numaralarını aşağı indirme / çift tıkla açma.

## Tespit Edilen ve Düzeltilen Hatalar (Audit)
1. **Görünmez / Hayalet Blok ve Metin Kaybı (3 Kök Neden):**
   - **`pageView.js` `token !== this.token` yarış durumu:** `commitMulti` (`pages:changed` + hemen ardından `page:changed`) veya ardışık `render()` çağrılarında `rec.key` değişmediği için `syncBlocks` yeni `paintBlock` başlatmıyor, ancak `this.token` arttığı için önceki `render()`'ın arka planda biten `renderPartPreview` çizimi `token !== this.token` yüzünden iptal ediliyordu; sonuçta `<canvas>` boş/şeffaf ve canlı metin `<svg>` eklenmemiş halde **görünmez hayalet blok** olarak kalıyordu. Blok başına `el._paintTok` sayacına geçilerek kökten çözüldü.
   - **`PREVIEW_MAX = 40` / `24 MP` senkron sıfırlama:** `%150+` yakınlaştırmada veya DEPO ile çok sayıda parçalı blok yerleştirilen sayfalarda önbellek sınırı aşılınca aynı sayfadaki aktif önizleme tuvalleri anında `width = 0` yapılıyordu. Sınır `160` parça / `64 MP`'ye çıkarıldı, sıfırlama `stashPreview` sonrasına (`200ms`) ertelendi ve `dropIfBlank` yalnızca canlı `gsvg` gerçekten eklendiğinde çalışacak şekilde korundu.
   - **`pageModes.js` az metinli vektör sayfalarda otomatik `safePatch` (`pg.blocks = []`) sıfırlaması:** Büyük görsel + gerçek vektör kelimeler içeren sayfalarda (`realWordCount >= 2`) `noText` ve `heavyVisualLowText` tetiklenip tüm blokları siliyordu; ayrıca arka plan `analyzeAllInBackground` geçişi `pg.version` artırmadan ve `'live'` (metni soyulmuş) raster'ı temizlemeden `pg.blocks = []` yapabiliyordu. Gerçek vektör kelimesi olan sayfaların otomatik `safePatch`'e düşmesi engellendi; gerçek taranmış sayfalarda ise `version++`, `rasters.dropPage` ve `page:changed` bildirimi zorunlu kılındı.

## Yeni Özellikler ve Arayüz İyileştirmeleri
2. **DEPO Arayüz Yenilemesi + `En üste / En alta ekle` + `Mevcut sayfaları sil`:**
   - [assets/icons/icons.js](../assets/icons/icons.js), [src/ui/workspace/depotPanel.js](../src/ui/workspace/depotPanel.js), [src/styles/depot.css](../src/styles/depot.css): `📦` emojisi kaldırılıp uygulamanın monokrom çizgi ikon diliyle uyumlu `depot` SVG ikonu eklendi; DEPO boşken (`0` öğe) yüzen hap tamamen gizlenerek ekran kalabalığı sıfırlandı; sağ kaydırma çubuğundan içeri alındı (`right: 34px`), siyah tarayıcı focus çerçevesi (`outline: none`) kaldırılıp **Daylight Frosted Glass** kapsül tasarımına geçirildi.
   - [src/ui/modals/depotPackModal.js](../src/ui/modals/depotPackModal.js) & [src/app/depotCommands.js](../src/app/depotCommands.js): Otomatik yerleştirme penceresine **`En alta ekle` / `En üste ekle`** konumu ve **`Mevcut sayfaları sil (yalnızca yeni sayfalar kalsın)`** seçeneği eklendi (tek `Ctrl+Z` ile silinen tüm eski sayfalar geri gelir ve PDF çıktısı sorunsuz üretilir).
3. **Sayfa Numaralarını Aşağı İndirme + Çift Tıklama / Sürükleme:**
   - [src/model/pageNumbers.js](../src/model/pageNumbers.js), [src/ui/modals/pageNumbersModal.js](../src/ui/modals/pageNumbersModal.js), [src/ui/workspace/pageNumBadge.js](../src/ui/workspace/pageNumBadge.js), [src/styles/blocks.css](../src/styles/blocks.css): `cfg.margin` (`4–110 pt`) ve `cfg.size` (`8–24 pt`) desteği eklendi; sayfa üzerindeki numaraya **çift tıklayınca** ayarlar penceresi açılır, numarayı **yukarı/aşağı sürükleyince** tüm sayfalarda anlık olarak kenara yaklaştırılır/uzaklaştırılır (hem ekranda hem PDF çıktısında birebir, `Ctrl+Z` destekli).

## Doğrulama
- Yeni testler: `tests/fix67AuditGhostDepotAndPageNums.test.mjs` (`4/4` pass, gerçek PDF export + `replaceExisting` + `Ctrl+Z` dahil).
- İlgili tüm koridor/sayfa modu/DEPO/bölme/tablo testleri (`24/24` pass), `OVER700: []`, `I18N_SYNC: true 661 661`.
