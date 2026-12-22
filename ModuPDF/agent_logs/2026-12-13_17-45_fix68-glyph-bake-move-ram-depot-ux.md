# fix68: Kayıp Metin (Clipped Multiply Bake), Taşınan Blok Görsel Silinmesi, RAM Dengesi ve DEPO/Arayüz İyileştirmeleri
- **Timestamp:** 2026-12-13 17:45 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Sayfa 3'te kaybolan metinlerin (`TEKRAR FASİKÜLÜ-1`, `TEMEL EĞİTİM`, Soru 3, Soru 4 telefon içi) ve blokları hareket ettirince kutucuk/görsellerin silinip yalnızca çıplak metnin kalması sorununun evrensel çözümü.
  2. `previewCache` RAM kullanımının dengelenmesi.
  3. DEPO geliştirmeleri: `Ekleme konumu` altında tek satır `"Mevcut sayfanın altına ekle"`, `"Mevcut sayfaları sil"` varsayılan seçili, DEPO içi sürükle-bırak kart sıralama, isteğe bağlı otomatik soru numaralandırma (`1. 2. 3.` / `1) 2) 3)` + başlangıç numarası), `Ctrl+D` ile depoya ekleme.
  4. Sağ tık menüsünden `"Depoya ekle"`nin kaldırılması ve tekli/çoklu yüzer araç çubuğunun yatayda daraltılması.
- **Root Cause:**
  1. **Kayıp metinler (`src/engines/render/glyphCapture.js`):** `pdf.js` sayfanın ilk metinlerini `PENDING` kuyruğunda toplarken, sayfa ortasında küçük bir `clip` path içinde `multiply` gölge (`drawImage`/`fill`/`stroke`) çizildiğinde `if (!plain(this)) bake(this.canvas)` çağrısı o ana kadar birikmiş tüm sayfa gliflerini `PENDING`'den silip aktif 15×18pt clip yolunun içine boyayarak görünmez hâle getiriyordu.
  2. **Taşıyınca görsellerin/kutuların silinmesi (`src/model/blockState.js` + `src/ui/workspace/pageView.js`):** `partTransparent(part, block)` taşınan bloklar için `true` döndürürken (`!isPartIdentity`), `partNeedsPreview(part, block)` `false` döndürüyordu. Düz sayfalarda (`!useCleanBase`) `tp === true && needsPrev === false` durumuna düşülüyor, ne `raster` kopyalanıyor ne de `renderPartPreview` çalışıyordu; `<canvas>` tamamen boş kalıp yalnızca SVG metin katmanı görünüyordu.
- **Changes Made:**
  - `src/engines/render/glyphCapture.js` — `fill`, `stroke`, `drawImage` içindeki yıkıcı `if (!plain(this)) bake(this.canvas);` çağrıları kaldırıldı (scratch group `else bake(img);` korundu).
  - `src/model/blockState.js` — `partNeedsPreview` içine `!isPartIdentity(block, part)` eklendi (`partTransparent` ile %100 tutarlı).
  - `src/ui/workspace/pageView.js` — `needsPrev` içine savunmacı `|| tp` eklendi; ilk taşıma anında flicker olmaması için güvenli `raster` önizleme yer tutucusu eklendi; RAM dengesi için `PREVIEW_MAX = 60, PREVIEW_MAX_PX = 24e6` ve ekran dışı sayfaları önce sıkıştırılmış PNG stash'e atan `pickEvictKey()` eklendi.
  - `src/ui/workspace/contextMenu.js`, `tests/step1Ux.test.mjs` — Sağ tık menüsünden `addToDepot` kaldırıldı.
  - `src/styles/blocks.css` — Tekli ve özellikle çoklu seçim `.ftb` yüzer araç çubuğu butonları yatayda daraltıldı.
  - `src/app/appActions.js` — Seçili blok(lar) için `Ctrl+D` -> `addToDepot` kısayolu eklendi.
  - `src/ui/workspace/depotPanel.js`, `src/styles/depot.css` — DEPO çekmecesinde sıra numarası ve sürükle-bırak kart sıralama (`store.moveItem`, `.drop-before`/`.drop-after`) eklendi (sayfaya sürükle-bırak bozulmadan).
  - `src/core/depotPacker.js`, `src/ui/modals/depotPackModal.js`, `src/app/depotCommands.js` — `replaceExisting: true` varsayılan yapıldı; `Ekleme konumu` altına tam genişlik `"Mevcut sayfanın altına ekle"` (`afterCurrent`) eklendi; sol boşluk rezervli isteğe bağlı otomatik soru numarası (`1. 2. 3.` | `1) 2) 3)` + başlangıç) eklendi.
  - `src/i18n/tr.js`, `src/i18n/en.js` — 1:1 senkronize yeni anahtarlar eklendi.
  - `tests/fix68GlyphBakeMoveAndDepotUx.test.mjs`, `tests/fix67AuditGhostDepotAndPageNums.test.mjs` — Yeni doğrulama testleri eklendi ve `PREVIEW_MAX` beklentisi güncellendi.
- **Verification & Results:**
  - `node --test tests/fix68... tests/fix67... tests/fix66... tests/step1Ux... tests/resizeBg... tests/fix56...` — `23/23` passed.
  - `OVER700: []`, `I18N_SYNC: true 497 497`.
  - Full suite `node --test tests/*.test.mjs` — `520` toplam test (`516` pass, `0` fail, `4` skipped).
- **Next / Open Items:** Kullanıcıdan gerçek PDF üzerinde Sayfa 3 kayıp metin, blok taşıma, RAM ve yeni DEPO akışı geri bildirimi bekleniyor.
