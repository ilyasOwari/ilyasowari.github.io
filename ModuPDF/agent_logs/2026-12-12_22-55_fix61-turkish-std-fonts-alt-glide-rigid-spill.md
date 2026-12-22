# fix61 — Türkçe Standart Fontlar (`pdf.js`), `Alt + Sol Mouse` Üstten Kaydırma (%70 Atlama) & Yatay Kesim Çizgili Yeni Sayfaya Taşıma
- **Timestamp:** 2026-12-12 22:55 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. Gömülü olmayan fontlu PDF'lerde (ör. `OMU OKUYOR ÖĞRENCİ KİMLİK.pdf` — `ÖĞRENCİ BELGESİ`, `öğrenim`) `pdf.js` standart fontlarının Türkçe harfleri (`Ğ, ğ, İ, ı, Ş, ş`) eksiksiz göstermesi.
  2. Mıknatıs modunda `Alt + Sol Mouse` ile sürüklerken bloğun diğer blokların üstünde akıcı şekilde görünmesi, %70 altına kadar engelde bırakılırsa eski yerine dönmesi, %70+ geçilirse ve karşı tarafta yer varsa karşı tarafa oturması.
  3. Mıknatıs aşağı taşma onayında ("Yeni sayfaya taşı") sürüklenen bloğun mevcut sayfada kalması ve altındaki taşan bölümün yatay kesim çizgisi halinde (`free` balonlar ve sağ/sol tüm bloklar dahil, sayfa altbilgisi hariç) tek parça olarak A4 üst boşluğuyla (`54–72pt`) yeni boş sayfaya taşınması.
- **Root Cause:**
  1. `vendor/pdfjs/pdf.worker.min.mjs` `Helvetica` için Türkçe destekli `LiberationSans-*.ttf` kullanırken `Times` ve `Courier` için Türkçe çizimleri eksik `FoxitSerif*.pfb` ve `FoxitFixed*.pfb` Type1 fontlarını kullanıyordu.
  2. `interactions.js` `Alt` basılıyken doğrudan `planMove` çağırdığı için blok çakışan blokların kenarında kilitleniyordu; fareyle üstten kaymıyordu.
  3. `clamp.js` (`planMagnetMove`) aşağı itmede sürüklenen bloğu da taşma bölgesine sokabiliyor, swept çarpışma kontrolü yapmadığı için alt bloğu atlayabiliyordu; `magnetFlow.js` (`cascadeDown`) ise yalnızca X hizasında itilen/taşan tekil blokları taşıyıp yanındaki `free` konuşma balonlarını ve sağdaki fotoğrafları eski sayfada bırakıyor, ayrıca `mTop = 36` kullanıyordu.
- **Changes Made:**
  - `vendor/pdfjs/standard_fonts/` & `vendor/pdfjs/pdf.worker.min.mjs` — `assets/fonts/` içinden tam Türkçe destekli `Tinos-*.ttf` (`Regular`, `Bold`, `Italic`, `BoldItalic`) ve `Cousine-*.ttf` (`Regular`, `Bold`) kopyalandı; `vi` ve `hs` standart font tablolarında `Times-*` → `Tinos-*.ttf`, `Courier-*` → `Cousine-*.ttf` eşlendi.
  - `src/model/clamp.js` — `planAltGlideDrop` (%70 geçiş eşiği + karşı taraf boşluk kontrolü + snap-back) eklendi; `planMagnetMove` içinde sürüklenen bloğun `bottomLimit` içinde kalması, aşağı süpürme (`sweepA`) çarpışma tespiti ve `spillCutY` yatay kesim çizgisi hesaplaması eklendi.
  - `src/ui/workspace/interactions.js` & `src/styles/blocks.css` — Mıknatıs açıkken `Alt + Sol Mouse` sürüklemesinde blok diğer blokların üstünde (`alt-glide`, `z-index: 28`) fareyi birebir takip eder hale getirildi; bırakma anında `planAltGlideDrop` uygulanır.
  - `src/core/magnetFlow.js` & `src/core/controller.js` — `cascadeDown` `spillCutY` + `excludeIds` + `isPageChrome` desteği aldı; kesim çizgisi ve altındaki tüm bloklar (`free` balonlar ve sağ/sol sütunlar dahil, sayfa alt/üst bilgisi hariç) göreceli X/Y konumları bozulmadan `54–72pt` A4 üst marjıyla yeni boş sayfaya taşınır; sürüklenen blok 1. sayfada kalır.
  - `tests/fix58TurkishFontsAltGlideSpill.test.mjs` — `fix58.1` (`OMU OKUYOR ÖĞRENCİ KİMLİK.pdf` üzerinde gerçek `pdf.js` glif yolu doğrulaması), `fix58.2` (`planAltGlideDrop` %70 eşiği) ve `fix58.3` (yatay kesim çizgisiyle tek parça yeni sayfaya taşıma + undo) testleri eklendi.
- **Verification & Results:**
  - `node --test tests/fix58TurkishFontsAltGlideSpill.test.mjs tests/fix57PolishAndMagnet.test.mjs` — `12/12` passed.
  - `node --test tests/*.test.mjs` — `490` total: `486` passed, `0` failed, `4` skipped.
  - `OVER700: []` (tüm `.js/.mjs/.css/.html` dosyaları `<= 700` satır).
  - `I18N_SYNC: true 599 599`.
- **Next / Open Items:** Yok.
