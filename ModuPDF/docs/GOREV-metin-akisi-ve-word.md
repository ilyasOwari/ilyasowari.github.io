# GÖREV: Metin akışı + "Word'e ayarla" + Word (.docx) olarak kaydet

Önce `AGENTS.md` dosyasını baştan sona oku. Oradaki kurallar (özellikle 1. madde: değişiklik yoksa Uygula hiçbir şeyi değiştirmez, tablo algılama koduna dokunma, tr/en çeviri, internetsiz çalışma) bu görevde de geçerli.
Adımları SIRAYLA yap. Her adımdan sonra `node --test tests/*.test.mjs` çalıştır, hepsi geçmeden sonraki adıma geçme. Her adımdan sonra kullanıcıya (Owari) uygulamada denemesini söyle ve onay bekle.

## AMAÇ
Owari öğretmen; PDF'leri (çalışma kağıdı, sınav, ders notu) düzenleyip paylaşıyor. İstediği:
1. Aynı sütunda alt alta gelen metin (arada resim/tablo/kutu yoksa) TEK PARÇA olsun. Satır başına kadar olan cümleler tek paragraf; üst satırdan kelime silince alt satırdaki kelimeler yukarı akmalı.
2. Sütunlu sayfalar (2-3 sütun) asla yatay olarak birleşmemeli; her sütun ayrı kalır.
3. PDF, düzenlenebilir haliyle Word'e (.docx) aktarılabilsin; yazılar kaymasın.
Öncelik: görünüm ve düzenlenebilirlik. Sadelik. Çizgiler/çerçeveler/şekiller Word'e AKTARILMAZ (resim olarak da eklenmez).

## ADIM 1 — Ardışık metin bloklarını birleştir (PDF düzenleme)
Sorun: Aynı sütundaki ardışık paragraflar bazen ayrı bloklara bölünüyor, bu yüzden metin bloklar arasında akmıyor.
Nerede:
- `src/engines/segmentation/segment.js` → `segmentPage()` içindeki birleştirme zinciri. Özellikle `mergeAlignedBodyParagraphs()` (~404. satır). Yeni kuralı burada ya da hemen ardından yeni bir `mergeColumnTextRuns(blocks, textAtoms, gfx)` fonksiyonu olarak ekle.
- Gerekirse `src/engines/segmentation/cluster.js` → `clusterAtoms()` / `groupRows()` (sütun ayrımı burada oluşuyor; mantığını DEĞİŞTİRME, sadece oku).
Kural (iki blok A üstte, B altta ise birleştir):
- İkisi de yalnızca metin (resim, tablo, dolgu kutusu, çerçeve yok; `memberKinds()` kullan).
- Yatay olarak aynı sütunda: sol kenarları ±(yazı boyunun ~1 katı) içinde VE yatay örtüşmeleri dar olanın genişliğinin en az %70'i.
- Aralarındaki dikey boşluk ≤ yaklaşık 2 satır yüksekliği.
- Aralarında (dikeyde) başka bir blok/resim/çizgi YOK.
- Yazı boyları yakın (başlık ile gövde metni birleşmesin: boy farkı > %20 ise birleştirme).
- Yan yana duran bloklar (aynı satırda, farklı sütunlarda) ASLA birleşmez.
Paragraf ayrımı zaten `src/engines/text/textModel.js` (`buildTextModel`, ~243-290. satırlar: "paragraph starts") içinde yapılıyor; birleşen blokta paragraflar korunmalı, gerekirse orada düzelt.
Kontrol:
- Yeni test: `tests/columnMerge.test.mjs` — sentetik veriyle: (a) tek sütunda 3 ardışık paragraf → 1 blok; (b) 2 sütunlu sayfa → 2 blok, yatay birleşme yok; (c) arada resim varsa → ayrı bloklar; (d) başlık + gövde → ayrı.
- Uygulamada: tek sütunlu ve iki sütunlu bir PDF aç (Owari'den iste), blokların doğru olduğuna bak; Düzenle'de üst satırdan kelime silince alt satırın yukarı aktığını gör; hiçbir şey değiştirmeden Uygula → görünüm aynı.

## ADIM 2 — "Word'e ayarla" (yazı tiplerini Word yazı tiplerine çevir)
Amaç: Tüm metni, Word'de bulunan yazı tiplerinin ÖLÇÜSÜ BİREBİR AYNI eşlerine çevirmek; böylece Word'e aktarınca satırlar kaymaz.
Eşleme (paketteki yazı tipi → Word'deki adı):
- Carlito → Calibri
- Caladea → Cambria
- Tinos → Times New Roman
- Liberation Sans → Arial
- Cousine → Courier New
- Diğer tüm yazı tipleri: serif ise Tinos (Times New Roman), mono ise Cousine, aksi halde Carlito (Calibri). Kalın/italik korunur.
Nerede:
- Yeni dosya `src/engines/text/wordFonts.js`: `WORD_FONT_MAP` ve `toWordFont(fontInfo) -> { file, family, wordName }`. `assets/fonts/manifest.json` ve `src/engines/text/fontMatch.js` (`getManifest`, `matchFont`) kullanılır.
- Komut: `src/ui/ribbon/ribbonDefs.js` → 'page' grubuna yeni bir düğme ekle: `{ cmd: 'wordFonts', icon: 'text', label: 'wordFonts', tip: 'tipWordFonts' }`. Komut `src/main.js` içindeki `cmd()` switch'ine eklenir; işi `src/app/editCommands.js` içinde yeni bir fonksiyon yapar.
- İşlem: sayfadaki tüm metin bloklarını Düzenle'deki gibi yeniden yazdır (aynı metin, yeni yazı tipi). Mevcut düzenleme yolunu kullan (`src/engines/text/applyEdit.js`), yeni bir çizim sistemi YAZMA. Tek bir geri al (undo) adımı olsun.
- tr.js / en.js: `wordFonts: "Word'e ayarla"` / `"Word fonts"`, ipucu: "Tüm yazıları Word'de bulunan eş yazı tiplerine çevirir".
Kontrol: bir sayfada uygula → görünüm neredeyse aynı, satır kırılmaları aynı; geri al çalışıyor; dışa aktarılan PDF'te yazılar yeni yazı tipinde.

## ADIM 3 — Word (.docx) olarak kaydet
Nerede:
- `src/main.js` → `saveAsMenu()` (~519. satır): `{ label: t('saveAsDocx'), icon: 'saveAs', cmd: 'saveDocx', 'data-testid': 'save-docx' }` ekle.
- Yeni dosya `src/engines/export/docxExport.js` (700 satırı geçme; gerekirse `docxXml.js` ile böl):
  - ZIP: dış kütüphane EKLEME. Sıkıştırmasız (store) basit bir ZIP yazıcı + CRC32 yaz (`src/engines/export/zipStore.js`). Program internetsiz çalışmalı.
  - Gerekli parçalar: `[Content_Types].xml`, `_rels/.rels`, `word/document.xml`, `word/_rels/document.xml.rels`, `word/styles.xml`, resimler `word/media/`.
  - Sayfa boyutu: her sayfa ayrı bölüm (section), PDF sayfa boyutu (pt × 20 = twip), kenar boşluğu 0.
  - Her METİN BLOĞU: sayfada sabit konumlu bir metin kutusu (`wp:anchor` + `wps:txbx`, konum ve genişlik bloğun kutusundan, EMU = pt × 12700). İçinde gerçek paragraflar (`w:p`), satır satır DEĞİL; satır sonlarını Word kendisi kaydırsın. Yalnızca paragraf başlarında yeni `w:p`.
  - Biçim: yazı tipi = Adım 2'deki Word adı, punto (`w:sz` = pt × 2), kalın, italik, renk, hizalama, satır aralığı (bloktaki satır yüksekliğinden, `w:spacing w:line` exact).
  - Metin kutusunun genişliği bloğunkiyle aynı, iç boşluk 0, çerçeve yok; yüksekliği "metne göre büyü".
  - TABLOLAR: gerçek Word tablosu (`w:tbl`), hücre metinleri ve sütun genişlikleri; renk dolguları `src/core/tableStyle.js` → `cellFill()` ile.
  - RESİMLER: `wp:anchor` ile aynı konumda resim (PNG/JPG).
  - Çizgiler, çerçeveler, şekiller, arka plan: AKTARMA.
  - Metin verisi: Düzenle'nin kullandığı model (`src/engines/text/textModel.js` → `buildTextModel`, `src/engines/text/editSession.js`); düzenlenmiş bloklarda düzenlenmiş metni kullan.
- Kaydetmeden önce yazı tipleri Word'e ayarlı değilse kullanıcıya küçük bir uyarı: "Kayma olmaması için önce 'Word'e ayarla' önerilir." (tr/en).
- tr.js / en.js: `saveAsDocx: "Word (.docx) olarak kaydet"` / `"Save as Word (.docx)"`.
Kontrol:
- Yeni test `tests/docxExport.test.mjs`: zip yapısı geçerli (parçalar var, CRC doğru), document.xml'de beklenen paragraf sayısı.
- Elle: dosyayı Word'de aç → yazılar yerinde, düzenlenebilir; üst satırdan kelime silince alttaki yukarı akıyor; iki sütun yan yana ayrı kutular; tablo düzenlenebilir.

## YAPMA
- Tablo algılama koduna, OCR'a, mevcut PDF dışa aktarmaya (`exporter.js`, `partBuilder.js`) dokunma (Adım 3 yalnızca okur).
- Yeni npm paketi / CDN ekleme.
- Bir adımı bitirmeden diğerine geçme.
