# OCR motoru: Tesseract + PaddleOCR (fix28, fix29)

Antigravity için kısa not.

## Ne değişti
1. **En büyük kazanç: net sayfa görüntüsü.** OCR, ekrandaki sayfa görüntüsünü (çoğu zaman ~1,3 px/pt)
   3–3,5 px/pt'ye büyüterek okuyordu; harfler bulanıktı. Artık `ocrScan.ocrBase()` sayfayı OCR çözünürlüğünde
   pdf.js ile yeniden çizer (silinen/boyanan yerler ekrandaki gibi). Çok büyük sayfalarda (>40 MP) eski yola düşer.
   Tesseract'ın doğruluğu bununla ~%84/%94'ten ~%95/%99.7'ye çıktı.
2. **PaddleOCR motoru (isteğe bağlı).** `src/engines/ocr/paddle.js` (ana iş parçacığı) + `paddleWorker.js` (worker).
   - onnxruntime-web 1.31.1, yalnızca WASM (`vendor/ort`, ~15 MB). `launch.mjs` COOP/COEP gönderir → çok iş parçacıklı WASM. Başlık gönderemeyen sunucularda (GitHub Pages) `coi-serviceworker.js` (index.html'de ilk script) aynı başlıkları bir service worker ile ekler: ilk ziyarette bir kez yeniden yüklenir, sonra `crossOriginIsolated` = true (Paddle ~8 s → ~2,4 s). Başlıklar zaten varsa hiçbir şey yapmaz.
   - Modeller `assets/models/paddle/`: `det_v5_mobile.onnx` (4,8 MB), `rec_latin_v5.onnx` (7,9 MB), `latin_dict.txt`.
   - İlk OCR'da tembel yüklenir (ilerleme yüzdesi gösterilir), sonra bellekte kalır. Büyük dosyalar ETag ile önbelleğe alınır.
   - Yükleme/okuma hatası ya da zaman aşımı (180 s / 120 s) → otomatik Tesseract + uyarı mesajı.
   - Çıkış Tesseract ile aynı kelime biçimindedir (`{text, confidence, bbox}`); kelime kutuları mürekkebe göre sıkılaştırılır,
     sonra aynı satır/sütun/kalın/renk hattına girer.
   - `restoreTurkishLetters` (trDict.js): latin model ı/İ'yi i/I okur, ş'yi bazen atar, Í/ō gibi yabancı aksanlar üretir.
     Sözlük + ek çözümlemesiyle i/ı, ğ/ş/ç/ö/ü çiftleri ve düşen "ş/ış/iş" geri konur.
3. ~~Ayarlar'daki motor seçimi~~ → fix29'da "Sayfayı tara" penceresine taşındı (aşağıda).

## Ölçümler (headless Chrome, CPU/WASM, 2 tarama sayfası, kelime recall / precision)
| Motor | scores | report | sayfa başı süre |
|---|---|---|---|
| Tesseract (net görüntü) | 0.948 / 0.948 | 0.997 / 0.991 | ~9–11 s |
| Paddle mobile det (varsayılan Paddle) | 0.943 / 0.900 | 0.975 / 0.966 | ilk ~4.6 s, sonra ~4 s |
| Paddle server det (88 MB) | 0.976 / 0.915 | 0.972 / 0.965 | ~14–15 s |

Server det ortalamada yalnızca ~1,5 puan daha iyi (scores +3,3, report −0,3) → kurala göre mobile gönderildi.
Server modeli denemek için `det_v5.onnx` dosyasını `assets/models/paddle/` içine koyup
`localStorage['pdfflow.ocrDet'] = 'server'` yapın. Diğer ayar: `pdfflow.ocrSide` (algılama için en uzun kenar, varsayılan 1920).

## Bilinen sınırlar
- WebGPU kapalı: headless testte oturum açılışı >70 s sürdü, sürücü hataları yanlış metin verebilir.
- Paddle'da kalın yazı tespiti Tesseract'tan zayıf (kutular CTC adımlarından gelir).

## fix29: Hızlı / Kaliteli, imza-mühür, iki yana yaslı metin, alanı geri al, arka plan temizliği
1. **"Sayfayı tara" penceresi** (`simpleModals.openScanDialog`, seçim `localStorage['pdfflow.scanPrefs']`):
   - **Hızlı** = yalnız PaddleOCR mobile (~4 s/sayfa). Paddle açılamazsa Tesseract + uyarı.
   - **Kaliteli** (varsayılan) = Tesseract (net görüntü) ve Paddle **aynı anda** okur, `ocrFusion.fuseWords` kelime kelime oylar:
     kutu örtüşmesiyle eşleştirme (union-find), güven + sözlük + iki motorun uyuşması + Türkçe harf puanı. Tesseract'ın kutuları/kalınlığı
     korunur, Paddle yanlış okunan harfleri düzeltir. Yalnız Tesseract'ın gördüğü zayıf bilinmeyen "kelime" (< 65) ve yalnız Paddle'ın
     gördüğü < 92 kelime atılır. `ocrOptions.fuse=false` → eski Tesseract.
   - "Arka planı temizle" kutusu (yalnız taranmış/fotoğraf sayfalarda açık).
2. **İmza, mühür, logo** (`pageStructure.inMarkUnsure`): renkli mürekkep (mavi/kırmızı payı ≥ %35), basılı kelimenin içinde elle yazılmış
   parça (`penPart`, ör. "03/11/2026"daki mavi "03"), logo bölgesi ve koyu bant kenarına taşan "kelime" → yalnız iki motorun da yüksek
   güvenle aynı okuduğu bilinen kelimeler kalır; gerisi **dokunulmadan** orijinal görüntü olarak durur (yama yok, metin yok).
   Logo bölgesindeki sayılar/kısa kodlar (≥ 55) ve 4+ harfli siyah sözlük kelimeleri (≥ 75) korunur (yoğun tablolarda yanlış logo bölgeleri).
3. **İki yana yaslı metin** (`reconstructLines`): satırın kendi boşluk düzeni (`isJustifiedLine`); geniş boşlukta bölmek için boşluğun
   yukarı/aşağı satırlarda da hizalı olması gerekir (`corridorRows`, yaslı satırda ≥ 3 satır). Hücre/paragraf tek blok kalır.
   Aynı hücrede alt alta kayan etiket satırları tek boyut alır (`harmonizeLabelLines`); kısa satırlarda boyut x-yüksekliğiyle sınırlanır (`lineXHeight`).
4. **"Bir alanı eski hâline döndür"** (Şüpheli Kelimeler panelinin altında; şeritte de `tool:restoreArea`): dikdörtgen çizilir, içindeki
   OCR blokları ve onların yamaları (`ocrId` etiketi) kaldırılır, alan `page.keepOriginal`'a eklenir (sonraki OCR orayı okumaz).
   Tek geri alma adımı (`commit('restoreArea')`; snapshot/autosave `keepOriginal` içerir; sayfa sıfırlama temizler).
5. **Arka plan temizliği** (`bgClean.cleanScanImage`, ~0,2 s/sayfa): döşeme başına kâğıt tonu (90. yüzdelik), yumuşatılmış harita ile
   düz alan düzeltme; açık gri/sis → tek açık ton, koyu mürekkep → koyu, renkler korunur; tek başına lekeler silinir (i noktası, virgül kalır);
   fotoğraf döşemeleri (orta tonlar) **olduğu gibi** kalır. Kaliteli/Hızlı taramada seçilirse sayfa görüntüsü temizlenmiş tek resim olur
   (arkada, `_cleanBg`), okunan kelimeler o resimde kâğıt tonuyla boyanır, OCR metin blokları üstte. "Eski hâline döndür" bu sayfada
   resmin o parçasını orijinalden yeniden temizleyerek geri getirir.
