# fix151 — Paket 3: Otomatik Mıknatıs Sayfa Gönderimi, Arayüz Sadeleştirme, Düzenle/Zoom Hız-RAM ve Tablet PC Modu Dokunmatik Desteği
- **Timestamp:** 2026-12-20 17:07 (local time)
- **Agent / Session:** Antigravity (Paket 3 / `fix151`)
- **User Goal:**
  1. `"Önceki / Sonraki sayfaya gönder"` özelliğini soru penceresi olmadan sadeleştirmek: hedef sayfada yatay satır bantlarını Mıknatıs gibi `12 pt` boşluk korumasıyla sıkıştırıp yalnızca en alta (önceki sayfa) / en üste (sonraki sayfa) eklemek; sığmıyorsa araya otomatik yeni boş sayfa açıp oraya taşımak.
  2. `"Düzenle"` içindeki hatalı elle `"Tablo"` dönüştürme düğmesini kaldırmak.
  3. `"Serbest Akış"` açıkken sağ tık menüsündeki `"Düzene dâhil et / Serbest hareket ettir"` ögesini gizlemek.
  4. Mevcut özellikleri kırpmadan `Düzenle` önizleme hızını artırmak, geçici/kapanış canvas RAM birikimini kesmek ve zoom sırasındaki gereksiz `pdf.js` yeniden çizimlerini azaltmak.
  5. Tabletlerde `"PC Modu"` aktifken uzun basınca sağ tık menüsünün açılmasını, güvenilir çift dokunmayı ve parmak dostu tutamaç tıklama alanını sağlamak.
- **Root Cause:**
  1. `pageOps.js` `tryPlacePrev`/`tryPlaceNext` ortadaki geniş boşlukları akordeon gibi daraltmıyor, yan yana sığdırmaya çalışıyor ve `mode === 'shift'` 2., 3. sayfalara kadar blok kovuyordu; `editCommands.js` ayrıca modal soru soruyordu.
  2. `aeToolbar.js` içindeki `tableGridBtn` (`aeTablePromote.js`), gerçek tablo ızgarası olmayan metinlere yapay `cell` etiketi takarak bozuk tablo durumları üretiyordu.
  3. `contextMenu.js`, `Serbest Akış` açıkken bile kafa karıştırıcı `freeToggle` satırını gösteriyordu.
  4. `areaEditorObjects.js` önizleme ölçeğini `scaleOf * T.k * dpr * 1.25` (~450–540 DPI) hesaplıyor, geçici `c` canvas'ını sıfırlamıyor ve `aeToolbar.js` modal kapanışında `o.canvas` belleklerini boşaltmıyordu; `rescaleStage` ufak boyut değişimlerinde tüm nesneleri tekrar `pdf.js` ile çiziyor, `pageView.js` ise her ara zoom adımında `renderPartPreview` tetikliyordu.
  5. `interactions.js` `startDrag` içinde `setPointerCapture` yaptığı için tabletlerde PC Modu'ndayken tarayıcının uzun basma `contextmenu` olayı ve dokunmatik `dblclick` olayı bastırılıyordu.
- **Changes Made:**
  - `src/core/pageOps.js` — `COMPACT_GAP = 12`, `rowBandsOf`, `tryPlaceNext` (yalnız en üst), `tryPlacePrev` (yalnız en alt) ve tek-sayfa Mıknatıs sıkıştırması + sığmazsa otomatik boş sayfa (`moveToNewBlank`, Story `free` blokları dahil, diğer sayfalara dokunmadan tek `Ctrl+Z`).
  - `src/app/editCommands.js` — `askNextPageSpace` diyaloğu kaldırıldı; tek tıkla taşır ve sıkıştırma/boş sayfa bilgisini toast ile gösterir.
  - `src/i18n/tr.js` & `src/i18n/en.js` — `movedCompactedNext`, `movedCompactedPrev`, `movedBlankNext`, `movedBlankPrev` anahtarları 1:1 eklendi (`870/870`).
  - `src/ui/workspace/contextMenu.js` — `Serbest Akış` açıkken `freeToggle` gizlenir, kapalıyken görünmeye devam eder.
  - `src/ui/modals/ae/aeToolbar.js` — Elle `"Tablo"` dönüştürme düğmesi (`tableGridBtn`, `aeTablePromote` import) kaldırıldı; `m.close` içinde tüm `objs` önizleme canvas'ları sıfırlanır.
  - `src/ui/modals/areaEditorObjects.js` & `src/ui/modals/areaEditor.js` — `Düzenle` önizleme ölçeği `<= 2.0 px/pt` (~144 DPI) ile sınırlandı, geçici canvas `c` kopyalama sonrası `0×0` serbest bırakılır, `rescaleStage` yalnızca `> 1.35×` büyümede yeniden rasterize eder.
  - `src/ui/workspace/pageView.js` & `src/ui/workspace/pageViewHelpers.js` — `runOrDebouncePreview` eklendi; aktif zoom değişiminde mevcut önizleme anında CSS ile ölçeklenip `160 ms` sonra tek seferde keskin çizilir.
  - `src/ui/workspace/interactionHelpers.js`, `src/ui/workspace/interactions.js`, `src/styles/blocks.css` — `attachTabletPcTouch` eklendi (`480 ms` uzun basma sağ tık menüsü + `< 320 ms` çift dokunma ile `Düzenle`) ve `@media (pointer: coarse)` altında `.block .handle::after` / `.multi-bounds .handle::after` (`inset: -10px`) dokunma alanı eklendi.
  - `tests/fix151.test.mjs`, `tests/fix55Phase3EditRoomTableLayout.test.mjs`, `tests/fix140FreeFlow.test.mjs` — 5 yeni kapsamlı test eklendi ve kasıtlı UI değişiklikleri yansıtıldı.
- **Verification & Results:**
  - `node --test tests/fix148MobileErgonomicUi.test.mjs tests/fix151.test.mjs` — **17/17 passed**.
  - `node --test tests/*.test.mjs` — **901 total: 894 passed, 0 failed, 7 skipped** (eksik opsiyonel fixture PDF'leri).
  - Tüm düzenlenen JS dosyaları `<= 750` satır (`pageView.js` 746, `interactions.js` 748), `tr.js` ↔ `en.js` 1:1 anahtar uyumlu (`870/870`).
- **Next / Open Items:**
  - Paket 1 (`fix149`), Paket 2 (`fix150`) ve Paket 3 (`fix151`) tamamlandı; canlı kullanıcı testi bekleniyor.
