# fix143 — Story Worker `dash` Aktarımı ve İçi Boş Çerçeve Kutu Bağımsızlığı

- **Tarih:** 2026-12-19 02:08 (Europe/Istanbul, UTC+3)
- **Kapsam:** `F:\İndirilenler\ModuPDF\ModuPDF by Owari (v 1.0)`
- **Durum:** Tamam; Story Mode testleri 62/62 + yeni regresyon testi 0 hata.

## Kök Neden
1. `src/engines/story/storyPixelBridge.js` içindeki `stripPlanLayerForWorker`, nesneleri Web Worker'a gönderirken `dash` bayrağını taşımıyordu. Bu yüzden tarayıcıda kesikli zincir birleştirme (`okDash`) devreye girmedi; yalnızca `A.area < 40 && B.area < 40` kuralı çalıştı ve alan 40'ı geçtiği anda sağ-alt kesik kenarlar ayrı kalıp koptu.
2. `src/engines/story/storySplit.js` içindeki kesik kutu birleştirmesi tüm parçaların `isStrokeOnly` olmasını istiyordu; alttaki beyaz dolgu (`fill`) 1–2 antialias piksel sızdırdığında kutunun bir yarısı `nonStroke = true` olup diğer yarısıyla birleşemiyordu.
3. Küçük iz birleştirme (`A.area < TINY`) içi boş bağımsız çerçeve/kutuları (`33×32 pt`, yalnızca ince kenar piksel alanı `~90 < 150`) küçük iz sanıp yanındaki ikona yapıştırıyordu.

## Yapılan Değişiklikler
- `src/engines/story/storyPixelBridge.js`: `stripPlanLayerForWorker` içinde `dash: !!o.dash` eklendi.
- `src/engines/story/storySplit.js`:
  - `A.dashed && B.dashed && d <= 6` (görüntüsüz, küçük/orta alanlı) ve `okDashConn` (kesikli kutu ile 2 px bağlantı çizgileri `d <= 4.5`) kuralları antialias sızıntısına dayanıklı hale getirildi.
  - Küçük iz birleştirmede içi boş bağımsız kutular (`aw >= 18 && ah >= 18 && aw * ah >= TINY * 2 && A.area >= 24`) yalnızca büyük parçanın kutusunun *içindeyse* (`>= %50` örtüşme) ona katılır; yandaki ikona yapışmaz.
- `tests/fix142UxAndDashedSplit.test.mjs`: `fix143` worker `dash` + bağımsız içi boş kesikli kutu testi eklendi.

## Doğrulama
- Story Mode test paketi (`fix142`, `fix79`, `fix88`, `fix93`, `fix97`, `storyConvert`, `storyAndCropFixes`, `storyDiagramGlyphs`) → **62/62 geçti, 0 hata**.
- `node --test tests/fix142UxAndDashedSplit.test.mjs` → **6/6 geçti, 0 hata**.
