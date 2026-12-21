# fix132 — Düzenle'de Komşu Hücreleri Tek Paragraf Yapma + Tam Geri Alma (Adım 3.3)

- **Tarih:** 2026-12-18 05:16 (UTC+3 / Europe/Istanbul)
- **Kapsam:** ModuPDF v1.0 — Adım 3.3
- **Değiştirilen / Eklenen Dosyalar:**
  - `src/ui/modals/ae/aeAdjacentMerge.js` (yeni, 377 satır): saf geometri/paragraf yardımcıları (`areAdjacentTextCells`, `pairAdjacent`, `readingOrder`, `joinCellParas`, `mergeAdjacentTextCells`, `snapMergeState`, `restoreMergeState`) + Düzenle bağlantısı (`setupAdjacentMerge`).
  - `src/ui/modals/ae/aeToolbar.js` (699 satır): mevcut **Tek paragraf yap** düğmesine komşu hücre birleştirme bağlandı; devre dışıyken ipucu görünsün diye düğme bir sarmalayıcı (`te-join-para-wrap`) içine alındı.
  - `src/ui/modals/areaEditorSync.js` (462 satır): Düzenle geri al/yinele anlık görüntüsüne bölüm yerleşim alanı genişliği ve `baseW` eklendi (`mg`), böylece birleştirme geri alındığında eski hâline birebir döner.
  - `src/i18n/tr.js` & `src/i18n/en.js` (628 / 628 satır, 1:1): `joinAdjacentHint`, `joinAdjacentOnly`, `joinAdjacentBlocked`.
  - `src/styles/modals.css` (730 satır): `.te-cell-multisel` seçim vurgusu, `.te-join-para:disabled { pointer-events: none }`.
  - `tests/fix132AdjacentCellMerge.test.mjs` (yeni, 11 davranış testi).

## Özet & Kararlar
1. **Çoklu seçim:** Önizleme sahnesi görünürken mevcut Shift+tık / çerçeve (marquee) çoklu seçimi kullanılır. Yalnızca metin içeren Düzenle görünümünde (sahne gizli, hücreler sağ/orta düzenleyici listesinde) Shift / Ctrl / Cmd + tık ile hücreler çoklu seçilir; seçili hücreler mor çerçeveyle vurgulanır. Düz tık seçimi bırakır.
2. **Katı komşuluk denetimi (`areAdjacentTextCells`):** İki hücre aynı satırda yan yana (dikey örtüşme ≥ %50, yatay boşluk ≤ max(12 pt, 3.5 × satır yüksekliği)) ya da aynı sütunda alt alta (dikey boşluk ≤ max(10 pt, 2.2 × satır yüksekliği)) olmalı. Aralarında başka bir metin/görsel bloğu ya da seçili başka bir hücre varsa reddedilir. 3+ hücre, komşuluk grafiği tek parça bağlıysa kabul edilir (zincir). Komşu değilse **Tek paragraf yap** devre dışı kalır ve ipucu nedenini söyler ("Yalnızca birbirine komşu hücreler…" / "…arasında başka bir blok var…").
3. **Temiz birleştirme:** Seçili hücreler okuma sırasına (üstten alta, soldan sağa) dizilir; ilk hücre birincil olur ve onun yazı tipi/stili korunur. Metinler tek boşlukla tek paragrafta birleşir (tire ile bitenlerde boşluk eklenmez). Birincil nesne birleşik kutunun sol üstüne taşınır ve yerleşim alanı birleşik genişliğe açılır; diğer hücreler silinir ve düzenleyici listesinden gizlenir. **Uygula** sonrası PDF çıktısı temizdir.
4. **Tam geri alma:** Birleştirme Düzenle geçmişine tek adım olarak yazılır; Düzenle içinde Ctrl+Z ayrı hücreleri metin, konum ve genişlikleriyle geri getirir, Ctrl+Y yeniden birleştirir. **Uygula** sonrası ana çalışma alanında geri alma da birleştirmeyi geri alır (sayfa blok sayısı 84 → 88).
5. Tek kutulu eski **Tek paragraf yap** davranışı (`joinAllParas`) değişmedi; çoklu seçim yokken düğme eskisi gibi çalışır.

## Doğrulama
- **Davranış testleri:** `tests/fix132AdjacentCellMerge.test.mjs` 11/11 geçti; tam test paketi 770 test (759 geçti, 0 hata, 11 skip).
- **Görsel (Headless Chromium + 200 DPI `pdftoppm`, `8.2 Worksheet.pdf` Sayfa 1, 5 yan yana hücre):**
  - `01-adjacent-cells-selected.png`: "go camping" + "running" Shift+tık ile seçili, **Tek paragraf yap** etkin.
  - Komşu olmayan "walk the dog" seçime eklenince düğme devre dışı + açıklayıcı ipucu; çıkarılınca yeniden etkin.
  - `02-adjacent-cells-merged.png`: "• go camping • running" tek düzenlenebilir paragraf; ikinci hücre kaldırıldı.
  - `03-merged-exported-pdf.png`: Uygula sonrası 200 DPI PDF çıktısında birleşik metin temiz.
  - `04-after-main-undo-workspace.png`: ana çalışma alanında geri alma sonrası 5 ayrı hücre geri geldi.
- **Kurallar:** tüm kaynak dosyalar ≤ 750 satır, `vendor/` dokunulmadı, yeni bağımlılık yok, `tr`/`en` 1:1, dosyaya özel kod yok.
- **PC kurulumu:** Kullanıcı uyuduğu ve bilgisayarına sonra aktarılmasını istediği için PC yedeği ve kurulum yapılmadı; `verify-fix132/fix132-deploy.zip` kuruluma hazır.
