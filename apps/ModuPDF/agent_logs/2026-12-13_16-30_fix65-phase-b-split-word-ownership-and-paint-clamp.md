# fix65 (Faz B): "Seçerek Böl" %50 Akıllı Metin Sahipliği + Görsel Paint Kesim Sınır Koruması

**Tarih:** 2026-12-13 16:30  
**Kapsam:** Faz B'nin iki maddesi (evrensel kurallar, belgeye özel kod yok).

## Değişiklikler
1. **"Seçerek Böl" %50 Akıllı Metin Sahipliği (Kademeli Satırlarda Harf Kesmeme):**
   - [src/core/boxSplitText.js](../src/core/boxSplitText.js): İki aşamalı saf modül oluşturuldu:
     - **Aşama 1 (`snapBoxRectByWords`):** Çizilen dikdörtgenin kenarlarını `%50` kelime örtüşme eşiğine göre (`SPLIT_WORD_THRESHOLD = 0.5`) yalnızca başka kelimeyle çakışmayan temiz boşluklarda dışa/içe oturtur.
     - **Aşama 2 (`partitionPartWordsForBox`):** Kademeli/girintili satırlarda düz dikdörtgen kenarı çakışma yaratıyorsa blokları Tetris şekline sokmadan her kelimeyi bütün olarak `>= %50` kuralıyla `keepSet`/`dropSet` (`keepG`/`removedG`) üzerinden paylaştırır; sıfır yarım harf, sıfır kayıp, sıfır kopya.
   - [src/model/partTextPurge.js](../src/model/partTextPurge.js): `purgePartOutside` içine `keepSet`/`dropSet` harf sahipliği ve düzenlenmiş `edit.runs` için kelime bazlı `%50` ayrımı (`wordThreshold`, `rawBox`, `excludeRawBox`) eklendi.
   - [src/model/splitOps.js](../src/model/splitOps.js): `splitBoxArea` yeni `splitPartsForBoxSelection` akışına bağlandı; kademeli satırda bir parçanın sahiplendiği bütün kelimelerin görsel olarak kesilmemesi için `q` çerçevesi yalnızca kendi kelimeleri etrafında genişler (komşu kelimeler `dropSet` ile gizli kalır).
2. **Görsel (Paint) Modunda Kırpılmış Blok (`_scanCutout`) Sınır Koruması:**
   - [src/engines/image/scanRegionOps.js](../src/engines/image/scanRegionOps.js): `clampRectAgainstCutouts(page, anchor, curPt)` eklendi; kullanıcı yeni kesim çizerken daha önce kesilip taşınmış `_scanCutout` bloklarının sınırına dayandığı yerde kesim durur (çakışma yok). `extractScanRegion` hem `anchor` kelepçesini uygular hem `composeRegion`'ı `{ excludeCutouts: true }` ile çağırır.
   - [src/ui/workspace/compose.js](../src/ui/workspace/compose.js): `composeRegion(..., { excludeCutouts = false })` parametresi eklendi; yeni arka plan kesimi alınırken eski `_scanCutout` blokları asla içine pişirilmez.
   - [src/ui/workspace/interactions.js](../src/ui/workspace/interactions.js) & [src/ui/workspace/workspace.js](../src/ui/workspace/workspace.js): Paint modunda seçim kutusu sürüklenirken (`pointermove`) anlık olarak `_scanCutout` sınırına kelepçelenir ve `anchor` bilgisi `extractScanRegion`'a iletilir.

## Doğrulama
- Yeni testler: `tests/fix65PhaseBSplitAndPaintClamp.test.mjs` (`4/4` pass).
- İlgili tüm bölme/Paint/son faz testleri: tamamı yeşil, `OVER700: []`, `I18N_SYNC: true 608 608`.
