# fix121 — Düzenle: Türkçe harfler için otomatik yerleşik yazı tipi

Tarih: 2026-12-18 00:16 (Europe/Istanbul) · Uygulama: ModuPDF by Owari (v 1.0) · Taban: fix120 · Görev: PIME-16

## Kullanıcı bildirimi
`1.pdf` tablo hücresine (ör. "geri dönüştürmek") Türkçe harf yazınca Uygula sonrası harfler bozuluyordu. İstek: orijinal yazı tipi Türkçe harfi çizemiyorsa o hücre otomatik olarak ModuPDF'nin yerleşik (Türkçe destekli) yazı tipiyle çıksın.

## Kök neden (yeniden üretildi: headless önizleme + dışa aktarılan PDF)
1. `1.pdf` (ReportLab) yazı tipleri `AAAAAA+DejaVuSans` / `-Bold` alt kümeleri: /Encoding YOK (builtin), FirstChar 0 – LastChar 127, ToUnicode gerçek kodları veriyor (ı=3, ü=4, ç=5, ş=6, ö=7, ğ=8, Ö=9, İ=15). `fonts.js` 128–255 kodlarını WinAnsi "tahmini" ile doldurduğu için `fromUni` ö→246, ü→252, ç→231 gibi SAHTE kodları seçiyordu (ilk kod kazanır).
2. `fontAvail.canDraw` bu sahte kodu kabul ediyordu: /Widths dışı kod MissingWidth ile >0 genişlik alıyor, glif kontrolünde Mac (1,0) cmap'te `0xF000+kod` araması ilgisiz bir glife (id 47) düşüyordu. Sonuç: ö/ü/ç (ve kalın yazıda Ü/Ö/Ç) çıktıda kutu/yanlış glif; önizlemede boşluk.
3. Yazı tipinde hiç olmayan Ş/Ğ zaten harf bazında yedek yazı tipine geçiyordu, ama hücre karışık (DejaVu + yedek) görünüyordu.

## Genel düzeltme
- `src/engines/pdf/fonts.js`: builtin/Standard kodlama tahminleri `approxUni` olarak işaretleniyor; ToUnicode/Differences ile gelen GERÇEK kod her zaman tahmini kodu yener (`fromUni`).
- `src/engines/text/fontAvail.js`: gömülü basit yazı tipinde /Widths aralığı dışındaki kod çizilemez sayılıyor; `0xF000+kod` (sembol) araması yalnızca (3,0) cmap varsa yapılıyor.
- `src/engines/text/cellFontFallback.js` (yeni) + `layout.js`: düzenlenen bir paragrafta (hücre) orijinal yazı tipinin çizemediği bir harf varsa, o yazı tipindeki TÜM harfler eşleşen yerleşik yazı tipine (aynı aile eşleştirmesi, kalın/italik varyant) geçiyor. Açık yazı tipi seçimi (`st.f`) olan harflere dokunulmuyor; yerleşik yazı tipi hücredeki bir harfi çizemiyorsa geçiş yapılmıyor; tüm harfleri çizilebilen hücreler orijinal yazı tipinde kalıyor.
- `src/engines/text/applyEdit.js`: bütün hücre yerleşik yazı tipine geçtiğinde Türkçe büyük harf 1.06 büyütmesi uygulanmıyor (yalnızca karışık hücrelerde).
- `src/engines/export/pageComposer.js` (doğrulama sırasında bulunan ayrı hata): dışa aktarımda, değişen bir çerçeve/kutu parçası `removedG` ile iç metin parçasına bıraktığı harfleri boşalttığı alanla birlikte siliyordu → `1.pdf`'te herhangi bir düzenlemeden sonra "Useful expressions" kutusunun iki satırı PDF'ten kayboluyordu (önizlemede vardı). `deferredOwners`: bu harflerin sahibi olan değişmemiş parça kendi formuyla üstte yeniden çiziliyor.

## Doğrulama
- Headless Chromium, `1.pdf`: "geri dönüştürmek" + " ğşçıİöüĞŞ", "araştırma" + " ğşçıİöüĞŞ" / " öç", "recycle" (kalın) + " ğüŞ" → Uygula → sayfa önizlemesi ekran görüntüsü: tüm harfler net, tek satır, sola doğru büyüyor. Dışa aktarılan PDF (buildOutput) pdftoppm 400 dpi ile render edildi: tüm Türkçe harfler doğru; desteklenen harf eklenen "araştırma öç" orijinal DejaVu'da kaldı; Ş/Ğ eklenen hücreler LiberationSans (kalın hücre LiberationSans-Bold) ile çıktı; "Useful expressions" satırları artık PDF'te. pdftotext metni doğru çıkarıyor.
- Düzeltme öncesi: önizlemede ç/ö/ü boşluk, PDF'te kutu (tofu) — ekran görüntüsüyle kayıtlı.
- Not: yerleşik yazı tipi (LiberationSans) DejaVu'dan biraz dar; geçiş yapılan hücre komşularından hafif farklı görünebilir.

## Değişen dosyalar (satır)
src/engines/pdf/fonts.js (385), src/engines/text/fontAvail.js (87), src/engines/text/cellFontFallback.js (yeni, 48), src/engines/text/layout.js (251), src/engines/text/applyEdit.js (689), src/engines/export/pageComposer.js (277), tests/fix121TurkishFontFallback.test.mjs (yeni, 117). i18n değişmedi (722/722). Yeni bağımlılık yok, vendor/ dokunulmadı.

## Testler
Kutu: 699 test, 688 geçti, 0 hata, 11 atlandı.
