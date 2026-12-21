# fix129 — Kavisli Ok Çoklu Büküm, Tek Sürüklemede Büyütme Sınırı ve Tek Başına Emoji 36 pt

- **Tarih:** 2026-12-18 04:00 (Europe/Istanbul, UTC+3)
- **Kapsam:** Kavisli Ok (`curvedArrow`) için çoklu büküm noktası, `planResize`/`planMultiResize` yapay büyütme tavanının kaldırılması, boş metin kutusuna eklenen tek başına emojinin 36 pt başlaması.

## Yapılan Değişiklikler
1. **Çoklu bükümlü Kavisli Ok**
   - Yeni `src/engines/shapes/shapeCurve.js`: `ins.bends = [{ x, y }, ...]` (eğri üzerindeki büküm noktaları). 2+ büküm varsa uniform Catmull-Rom spline tam kübik Bézier parçalarına çevrilir. Tek bükümlü eski oklar (`cp`) aynen kuadratik olarak kalır (geriye dönük uyumlu).
   - SVG önizleme ve küçük resimler çoklu bükümde `C` komutları, PDF dışa aktarım yerel `c` operatörleri kullanır (PNG rasterleştirme yok). Ok ucu son parçanın gerçek bitiş teğetine döner; gövde ok ucu tabanında kırpılır.
   - Ekleme: eğri çizgisine çift tıklama veya yalnızca Kavisli Ok seçiliyken görünen **+ Büküm** düğmesi (`shapePropsBar.js`). Silme: büküm tutamacına çift tıklama veya sağ tıklama (en az 1 büküm kalır; teke dönünce eski `cp` biçimine çevrilir).
   - Büküm tutamaçları `.shape-pt-handle.is-cp` kullanır (fix128 `inset: -6px` tıklama alanı korunur). `fitLineShapeBlock` / `shapePointsInPage` çoklu bükümleri taşır; büküm sürükleme undo ile kaydedilir.
   - Düğmeyle ilk büküm eklemede aynı noktaya ikinci büküm düşmesi düzeltildi (tek kuadratikte t=0.25 / 0.75).
2. **Büyütme sınırı** (`src/model/clamp.js`): `Math.min(k, 6)` ve `Math.min(k, 5)` yerine sayfaya sığma tavanı `Math.max(6|5, min(page.w/R.w, page.h/R.h))`. Sayfa sınırı ve çakışma kısıtları korunur.
3. **Tek başına emoji 36 pt** (`aeToolbar.js`, `aeSymbolEmojiPop.js`, yeni `standaloneEmojiSize.js`): Emoji menüsünden **boş** metin kutusuna emoji eklenince boyut 36 pt olur ve araç çubuğu boyut göstergesi güncellenir. Kutuda zaten yazı varsa boyut değişmez. Semboller etkilenmez.
4. i18n: `shapeAddBend`, `shapeAddBendTip` (tr `+ Büküm`, en `+ Bend`).

## Doğrulama
- `tests/fix129MultiBendAndEmojiUx.test.mjs`: 11 test, 0 hata.
- Tam paket: **743 test (732 geçti, 0 hata, 11 skip)**.
- Görsel: `verify-fix129/01-curved-arrow-multibend.png` (5 bükümlü S yolu, 5 büküm + 2 uç tutamacı, + Büküm düğmesi), `02-curved-arrow-exported-pdf.png` (200 DPI, net vektör eğri, hizalı ok ucu), `03-standalone-emoji-36pt.png` (36 pt emoji; tek sürüklemede büyütme bu görüntüde yakalanamadı, büyütme sınırı birim testle doğrulandı).
- Uygula sonrası emoji bloğunun seçim çerçevesi geniş (tam satır genişliği) görünüyor; bu fix129 kapsamı dışında ayrıca incelenmeli.
