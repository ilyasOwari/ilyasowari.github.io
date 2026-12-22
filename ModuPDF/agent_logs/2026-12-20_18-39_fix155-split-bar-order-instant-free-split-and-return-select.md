# fix155 — Böl Çubuğu Sıralaması, Anında Serbest Bölme ve Normal Böl Sonrası Seç'e Dönüş

- **Tarih / Saat:** 2026-12-20 18:39
- **Oturum / Ajan:** Antigravity (ModuPDF v1.0)

## 1. Kullanıcının Hedefi
1. `Böl` araç çubuğunda `Seçerek Böl` varsayılan kalıp **`Seçerek Böl`** ve **`Serbest böl`** sol başta ilk iki sırada yer alsın.
2. `Serbest böl` çizimi bittiğinde ayrıca `"Böl / İptal"` sormadan doğrudan bölsün (yanlışsa `Ctrl+Z` ile geri alınır).
3. Normal `Böl` ile bölme yapıldığında işlem sonrası otomatik **`Seç`** aracına dönülsün; yalnızca Ribbon sağ tıkındaki **`Çoklu böl`** (`toolSticky = true`) seçildiyse araç açık kalsın.

## 2. Kök Neden
- `src/ui/workspace/splitToolbar.js:64`: `Serbest böl` düğmesi PC'de `sticky: !isMob` (yani `sticky: true`) gönderiyordu; bu yüzden normal tek seferlik `Böl` açılmış olsa bile `Serbest böl` bitince `Seç` aracına dönmeyip takılı kalıyordu.

## 3. Yapılan Değişiklikler
- **[src/ui/workspace/splitToolbar.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/workspace/splitToolbar.js)** (95 satır):
  - Çubuk sırası `[ Seçerek Böl ] [ Serbest böl ] | Detaylı: [ Yatay ] [ Dikey ] [ ┼ Dörtlü ] | ✕ Çık` (mobilde `[ Seçerek Böl ] [ Serbest böl ] | ✕ Çık`) olarak güncellendi.
  - `Serbest böl` artık `sticky: !!app.toolSticky` miras alır: normal `Böl` sonrası anında `Seç`'e döner, `Çoklu böl` açıkken sürekli bölme modunda kalır.
- **[src/ui/workspace/freeShapeCropTool.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/ui/workspace/freeShapeCropTool.js)** (380 satır):
  - `_freeSplitOnly` modunda fare bırakıldığında geçerli kesim/alan varsa `"Böl / İptal"` çubuğu açmadan doğrudan `this.apply('split')` çağırır.
- **[src/main.js](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/main.js)** (743 satır):
  - `Serbest böl` aktifken Ribbon'da `Böl` düğmesine tekrar basınca `Seç`'e döner, `Kırp` düğmesine basınca doğrudan `Kırp`'a geçer.
- **[tests/fix154.test.mjs](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/tests/fix154.test.mjs)**: Sıralama, anında bölme ve `sticky: !!app.toolSticky` doğrulamaları eklendi.

## 4. Test Sonuçları
- `node --test tests/fix154.test.mjs tests/fix136UxAndErase.test.mjs tests/fix63SplitFixedToolbarAndBoxLock.test.mjs tests/fix69CropToolbarAndSpeechShape.test.mjs tests/fix98*.test.mjs`: **24/24 geçti, 0 hata** (`OVER750: []`).
