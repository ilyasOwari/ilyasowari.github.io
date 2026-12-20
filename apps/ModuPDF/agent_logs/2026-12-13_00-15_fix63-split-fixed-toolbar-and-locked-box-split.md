# fix63: Sabit Üst Bölme Çubuğu + Hedef Bloğa Kilitli Varsayılan "Seçerek Böl"

**Tarih:** 2026-12-13 00:15  
**Kapsam:** Bölme aracında kaybolan yüzen menünün düzeltilmesi ve `"Seçerek Böl"` + `"Detaylı: Yatay | Dikey | ┼ Dörtlü | L-Kesim"` deneyiminin tek sabit çubukta birleştirilmesi.

## Değişiklikler
- **[src/ui/workspace/splitToolbar.js](../src/ui/workspace/splitToolbar.js):** Bölme modu açıldığında üstte sabitlenen (scroll/hover ile kaybolmayan) araç çubuğu oluşturuldu. Varsayılan olarak `"Seçerek Böl"` aktif açılır; `"Detaylı"` seçeneği altında `Yatay`, `Dikey`, `┼ Dörtlü` ve `L-Kesim` net şekilde görünür.
- **[src/ui/workspace/scissors.js](../src/ui/workspace/scissors.js):** Kaçan/kaybolan `renderToolbar` kaldırıldı, varsayılan mod `'box'` (`Seçerek Böl`) yapıldı; hedef blok çerçevesi (`.sc-focus-frame`) ve çizim önizlemesi (`.sc-box-clip`) eklendi.
- **[src/model/splitOps.js](../src/model/splitOps.js) & [src/model/areaOps.js](../src/model/areaOps.js):** `box.blockId` / `rect.blockId` desteği eklendi — çizim blok dışına taşsa bile yalnızca hedef blok bölünür, arka plan veya komşu bloklar etkilenmez.
- **[src/main.js](../src/main.js), [src/styles/workspace.css](../src/styles/workspace.css), [src/i18n/tr.js](../src/i18n/tr.js), [src/i18n/en.js](../src/i18n/en.js):** Sabit bölme çubuğu montajı, stiller ve TR/EN metinler eklendi.

## Doğrulama
- `tests/fix63SplitFixedToolbarAndBoxLock.test.mjs` (`14/14` ilgili test geçti).
- Tam paket: `497` toplam test (`493` pass, `0` fail, `4` skipped), `OVER700: []`, `I18N_SYNC: true 604 604`.
