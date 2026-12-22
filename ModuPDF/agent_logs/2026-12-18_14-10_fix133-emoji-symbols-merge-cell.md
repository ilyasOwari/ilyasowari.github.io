# fix133 — Emoji Hızlandırma, Semboller Yenileme ve Tek Hücre Yap (Düzenle + Ana Sayfa Sağ Tık)

- **Tarih:** 2026-12-18 14:10 (Europe/Istanbul, UTC+3)
- **Kapsam:** Tek pakette 3 alt sistem (sıfır regresyon, tüm dosyalar <= 750 satır, `tr`/`en` 1:1 anahtar eşleşmesi)

## 1. Emoji Hızlandırma (PDF Kalitesi Korunarak)
- `assets/emojis/emoji-sprite.png` (yeni, 768×576 RGBA, 16×12 ızgara, hücre başı 48×48px, 377 KB): 186 Fluent Emoji tek PNG sprite sheet olarak önceden işlendi (186 HTTP isteği yerine 1 istek).
- `src/ui/modals/ae/aeSymbolEmojiPop.js`: Emoji menüsü tek sprite sheet (`ae-emoji-spr`) kullanır ve kapatılınca DOM önbelleğinde gizlenir (`cachedPops`). Headless Chromium ölçümü: ilk açılış ~3.2 ms, tekrar açılış ~0.26 ms (`imgCount: 0`, `sprCount: 186`).
- `src/engines/text/emojiGlyphs.js`, `src/ui/workspace/insertedSvg.js`, `src/ui/workspace/insertedPaint.js`: Sahnede ve tuvalde ön-rasterize edilmiş önbellekli 128–192px PNG bitmap kullanılır; sürükleme sırasında Chrome çok katmanlı SVG yeniden hesaplamaz.
- PDF dışa aktarım (`embedEmojiXObject` -> `rasterizeEmojiPngAsync(emoji, 256)`) doğrudan yüksek çözünürlüklü 256×256 PNG XObject üretmeye devam eder (200 DPI PDF üzerinde 38pt emojiler net doğrulandı).

## 2. Semboller Yenileme (87 Sembol, 5 Kategori, İpuçları, Son Kullanılanlar)
- `src/ui/modals/ae/aeSymbolCatalog.js` (yeni, 150 satır): 5 kategoride 87 sembol (`Tik ve Kutular` 8, `Matematik` 22, `Fen, Geometri ve Kümeler` 23, `Oklar ve Şekiller` 18, `Para, Hukuk ve Tipografi` 16), `°C`/`°F` iki karakterli korundu, tümü için TR/EN `title`/`aria-label` ipuçları ve `pdfflow.recentSymbols` (`localStorage`, son 9 sembol) eklendi.
- `src/engines/text/vectorGlyphs.js`: Carlito fontunda bulunmayan nadir işaretler (`⊘`, `∛`, `⇌`, `∅`, `⇔`, `↗`, `↘`, `≡`) için keskin PDF vektör glifleri eklendi. 87 sembolün tamamı 200 DPI PDF dışa aktarımında sıfır eksik kutu (tofu) ile doğrulandı.

## 3. Tek Hücre Yap (N) vs. Tek Paragraf Yap (Düzenle + Ana Sayfa Sağ Tık)
- `src/ui/modals/ae/aeAdjacentMerge.js`: `mergeCellsIntoOneCell` okuma sırasına göre aynı satırdaki hücreleri tek boşluk (` `), alt alta hücreleri satır sonu (`\n`) ile birleştirir; kapsayıcı alan birleşimi (`minX, minY, maxX, maxY`) oluşturur; zemin maskesini yalnızca orijinal hücre dikdörtgenleriyle (`origRects`) sınırlar.
- `classifyProximity`: Düzenle içinde ilk `Ctrl/Shift+tık` anında yakın aday hücreleri yeşil kesikli çerçeveyle (`.te-cell-neighbor-hint`) vurgular, uzakları tıklanabilir bırakıp hafif soluklaştırır (`.te-cell-distant-hint`, `opacity: 0.45`). Uzak/arada bloklu seçimde tek satır onay (`confirmMergeAction`) gösterir.
- 2+ hücre seçilince mevcut `Tek paragraf yap` butonu dolgulu mor-lacivert `Tek hücre yap (N)` kapsülüne (hücre birleştirme ikonuyla) dönüşür ve seçili hücrelerin yanında yüzen `Tek hücre yap (N)` kapsülü (`ae-merge-cell-pill`) görünür.
- `src/app/mergeTextCellCommand.js` (yeni, 243 satır), `src/ui/workspace/contextMenu.js`, `src/main.js`, `assets/icons/icons.js`, `src/styles/workspace.css`: Ana sayfada 2+ düzenlenebilir metin bloğu seçiliyken (görsel/fotoğraf/şekil/kilitli arka plan olsa bile) sağ tık menüsünde `Tek hücre yap (N metin)` görünür, yalnızca metin bloklarını birleştirir, görsellere dokunmaz, birleşik metni şeffaf zeminle görsellerin üst katmanında tutar, Ribbon `Birleştir` ile çakışmaz ve tek `Ctrl+Z` ile tamamen geri alınır.

## Doğrulama
- `tests/fix133Bundle.test.mjs` (yeni, 8 test) + tam test paketi: 778 test, 767 geçti, 0 hata, 11 skip.
- Headless Chromium + 200 DPI `pdftoppm` görsel doğrulama (`/workspace/modupdf-v1/verify-fix133/`): 6 ekran görüntüsü + 2 dışa aktarılan PDF doğrulandı.
