# fix86 — Evrensel `/FreeText` Annotation Düzleştirme (Flatten)

**Tarih:** 2026-12-14 17:05  
**Kapsam:** Tamamen evrensel PDF 1.7 (Bölüm 12.5.5) kuralı — belge/sayfa/kelimeye özel hiçbir kural yok.

## Yapılan Değişiklikler
- `src/engines/pdf/flattenAnnots.js` (`flattenFreeTextAnnots(doc)`):
  - Sayfadaki yazdırılabilir `/Subtype /FreeText` açıklamalarını (`F` bayrağında `Hidden (2)` veya `NoView (32)` olmayan ve `/AP /N` Form XObject görünüm akışına sahip) kendi `/BBox`, `/Matrix` ve `/Rect` dönüşüm matrisine göre sayfanın asıl `/Contents` akışına (`q ... cm /FlatAnnP... Do Q`) gömer.
  - Mevcut sayfa `/Contents` akışını `q ... Q` içine alarak CTM/grafik durumu izolasyonu sağlar.
  - Yalnızca düzleştirilen `/FreeText` girdilerini `/Annots` dizisinden temizler; `/Link` köprüleri ve diğer notlar aynen korunur.
  - `/FreeText` içermeyen normal PDF'lerde `0` döner (sıfır maliyet, belgede hiç değişiklik yapmaz).
- `src/core/session.js` (`Session.open` ve `Session.appendPdf`):
  - `loadPdfLib` sonrasında `flattenFreeTextAnnots` > 0 ise düzleştirilmiş baytları `srcBytes` ve `pdf.js` içine yükler; böylece hem ekranda çizim hem blok çıkarımı hem `"Düzenle"` hem de PDF/JPG çıktısı sorunsuz çalışır.

## Doğrulama
- Yüklenen sınav PDF'i (`GÖRELE ŞEHİT AHMET KÖROĞLU ORTAOKULU`): **13/13 `/FreeText` notu düzleştirildi** (`139 → 1847` glif, `17 → 44` metin satırı); başlık, 10 sorunun tamamı, not ve altbilgi Türkçe karakterleriyle birlikte düzenlenebilir bloklara dönüştü.
- Yeni testler: `tests/fix86FlattenFreeTextAnnots.test.mjs` (`3/3` geçti — `/Link` koruma, gizli `F=2` atlama, normal PDF no-op).
- İlgili regresyonlar (`fix86`, `fix85`, `fix84`, `fix83`): **17/17 geçti, 0 hata**.
- `OVER700: []`, `I18N_SYNC: true (684/684)`.
