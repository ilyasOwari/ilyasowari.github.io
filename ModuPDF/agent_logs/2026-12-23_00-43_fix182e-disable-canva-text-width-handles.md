# fix182e — Canva `|` Yan Metin Genişlik Tutamaçları Yedekte Tutularak Devre Dışı Bırakıldı

- **Tarih / Saat:** 2026-12-23 00:43
- **Ajan / Oturum:** Antigravity (execution turn)

## 1. Kullanıcı Hedefi & Sorun
Kullanıcı Canva tipi sol/sağ dikey `|` metin genişlik tutamaçlarının kodunun silinmeden yedekte tutulmasını, ancak şimdilik devre dışı bırakılmasını istedi (*"Bu özellik yedekte dursun ve silme ama şimdilik devredışı bırak, sonra düzeltirim"*).

## 2. Kök Neden / Yaklaşım
Özellikteki tüm mantık (`textWidthResize.js`, `interactions.js`, `blocks.css`, `mobile.css`) korunarak tek bir özellik bayrağı (`CANVA_TEXT_WIDTH_HANDLES_ENABLED = false`) arkasına alındı. Böylece:
- Bloklarda `.canva-text-w` sınıfı eklenmez (PC ve mobilde standart tutamaç görünümü geri döner).
- `canResizeTextWidth(b)` doğrudan `false` döndürdüğü için `startTextWidthResize()` tetiklenmez; `interactions.js` dosyasına dokunmaya gerek kalmaz.
- İleride tek satırla (`CANVA_TEXT_WIDTH_HANDLES_ENABLED = true`) özellik anında yeniden açılabilir.

## 3. Değiştirilen Dosyalar
- `src/ui/workspace/textWidthResize.js` — `export const CANVA_TEXT_WIDTH_HANDLES_ENABLED = false;` eklendi ve `canResizeTextWidth(b)` bu bayrağa bağlandı; `makeReflowClone`, `estimateMinWordWidth` ve `startTextWidthResize` eksiksiz yedekte korundu.
- `src/ui/workspace/pdfPageView.js` — `CANVA_TEXT_WIDTH_HANDLES_ENABLED` import edildi ve `.canva-text-w` sınıf toggle'ı bu bayrağa bağlandı (748 satır, `<= 750`).
- `tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs` — `fix182.2` testi bayrağın `false` olduğunu, `canResizeTextWidth(...) === false` döndürdüğünü ve `pdfPageView.js` tarafında `.canva-text-w` sınıfının bayrakla kapatıldığını doğrulayacak şekilde güncellendi; `fix182b`/`fix182c`/`fix182d` yedek kontrolleri korundu.

## 4. Çalıştırılan Komutlar & Sonuçlar
- `node --test tests/fix182CanvaHandlesMobileTablesAndTap.test.mjs` → **7/7 PASS** (`0` fail, `0` skip, `280.99 ms`).
- `fix182.4` satır limiti kontrolü → tüm değiştirilen JS dosyaları `<= 750` satır (`pdfPageView.js`: 748).
- Canlı tarayıcı testi kullanıcı kuralı gereği çalıştırılmadı.

## 5. Kalan Notlar / Sonraki Adım
- Özellik ileride düzeltilmek istendiğinde `src/ui/workspace/textWidthResize.js` içindeki `CANVA_TEXT_WIDTH_HANDLES_ENABLED` değerini `true` yapmak yeterlidir.
