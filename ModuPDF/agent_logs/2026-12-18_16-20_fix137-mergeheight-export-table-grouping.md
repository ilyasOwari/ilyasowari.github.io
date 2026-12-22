# fix137 — Tek hücre yap yüksekliği, kaydetme penceresi, çizgisiz kutu tablo değil, noktalı liste ve üst simge

- **Tarih:** 2026-12-18 16:20 (Europe/Istanbul, UTC+3)
- **Kapsam:** ModuPDF v1.0 (`/workspace/modupdf-v1/app`)
- **Durum:** Kod tamam; birim testleri 0 hata. Kullanıcı isteğiyle tarayıcı testi yapılmadı; kullanıcı kendisi test edecek.

## Yapılan Değişiklikler

1. **Tek hücre yap yüksekliği** — `src/ui/modals/ae/aeAdjacentMerge.js`: birleşen hücrenin `model.area.bottom` değeri birleşim yüksekliğine (`area.top + bbox.h / sc`) çıkarılır, `lastBaseline` aynı miktarda kaydırılır. `snapMergeState`/`restoreMergeState` artık `ab` (bottom) ve `lb` (lastBaseline) saklar/geri yükler; Ctrl+Z temiz döner.
2. **PDF Olarak Kaydet penceresi** — `src/app/appActions.js`: yeni `needsExportSizeChoice(pages, openedLightweightA3)`; pencere yalnızca A3'ten büyük sayfası olan (uzun kenar > A3 uzun kenar × 1.03, kısa kenar > A3 kısa kenar × 1.03 veya alan > A3 alanı × 1.06) ya da hafif A3 modunda açılmış belgelerde açılır. A4 / Letter / A3 belgeler doğrudan orijinal boyutta kaydedilir. `src/ui/modals/exportSizeModal.js`: yalnızca **Orijinal** ve **A3** seçenekleri (A4 kartı kaldırıldı). `src/styles/modals.css`: kart ızgarası 2 sütun. `exportPageSize.js` içindeki `a4` desteği korundu.
3. **Çizgisiz kutular tablo sayılmaz** — `src/engines/text/textModel.js`: yan yana metin sütunları yalnızca grup içinde gerçek iç ayırıcı çizgi (sütunlar arasında ince dikey ya da satırlar arasında ince yatay çizgi/şerit) varsa tablo hücresi olur; yalnızca dış kutu çerçevesi sayılmaz.
4. **Dar metin gruplama kuralları** — `src/engines/text/textModelTables.js`: nokta imiyle (`· • ▪ ▫ ◦ ∙ ‣`) başlayan bir liste ögesi, solundaki nokta imli ögeyle yatayda birleşmez. `src/engines/text/textModel.js`: alt satırdaki kısa nokta imli öge üstteki nokta imli satıra eklenmez; tamamen kısa nokta imli satırlardan oluşan paragraf her satırı ayrı hücre olacak şekilde bölünür. `src/engines/segmentation/atoms.js`: rakamla biten satırın hemen sağındaki küçük ve yukarıda duran `st/nd/rd/th` eki o sayıya bağlanır.

## Doğrulama
- `node --test tests/*.test.mjs` → 805 test, 794 geçti, 0 hata, 11 atlandı. Yeni `tests/fix137EditorAndExport.test.mjs` 5/5.
- Kullanıcının referans PDF'i (node + analiz, tarayıcı yok): kelime kutusundaki 10 `·` ögesi 10 ayrı hücre; `1st…5th` / `10th…50th` kutusu tablo değil, iki normal metin sütunu; üst simgeler sayılara bağlı.
- tr/en 808/808 anahtar, 1:1 (i18n değişmedi). Dokunulan dosyaların tümü ≤ 750 satır.
- PC yedeği: `C:\Users\Owari\ModuPDF-v1.0-yedek-fix137-oncesi.zip` (vendor hariç).
