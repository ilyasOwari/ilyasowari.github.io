# fix140 — Ribbon Akış Grubu ve "Serbest Akış" Modu

- **Tarih:** 2026-12-19 00:26 (Europe/Istanbul, UTC+3)
- **Kapsam:** `F:\İndirilenler\ModuPDF\ModuPDF by Owari (v 1.0)`
- **Durum:** Tamam; ilgili ve tam paket testler 0 hata.

## Kullanıcı Hedefi
1. Son yapılan işlemleri (`fix136`–`fix139`) incelemek ve hata varsa düzeltmek.
2. Ribbon `Akış` grubunu **`Serbest Akış` — `Mıknatıs` — `Arka Planı Sabitle`** sırasına getirmek (`Arka Planı Sabitle` `Sayfa & Zemin` grubundan taşındı; `Sayfalar arası geçiş` kaldırıldı).
3. `Serbest Akış` varsayılan olarak açık olsun, sağ tıktaki `freeObj` ikonunu kullansın:
   - Açıkken tüm ögeler varsayılan olarak serbest hareket etsin; sağ tıkta **"Düzene dâhil et"**, düzene dâhil edilen ögede **"Serbest hareket ettir"** çıksın.
   - Kapalıyken tüm ögeler düzen içinde çalışsın; sağ tıkta **"Serbest hareket ettir"**, serbeste alınan ögede **"Düzene geri al"** çıksın.

## İnceleme & Düzeltilen Hata
- `fix136`, `fix138`, `fix139` temiz.
- `tests/fix137EditorAndExport.test.mjs` (`fix137.4`): yedek sentetik PDF'te `loadStd14()` çağrılmadığı için Helvetica glif genişlikleri yanlış (`0.05 * size`) hesaplanıyor ve `1st/10th` üst simgeleri ayrılıyordu; ayrıca `·` liste sütunları gerçek Helvetica genişliklerine göre çok bitişik (`xs = [110, 170, ...]`) yerleştirildiği için satır birleşiyordu. `await loadStd14()` eklendi ve sütun aralıkları gerçek genişliklere göre açıldı (`xs = [36, 128, 250, 326, 456]`).

## Yapılan Değişiklikler
- `src/core/freeFlow.js` *(yeni, 34 satır)* — `isFreeFlowOn`, `isBlockFree`, `planFreeMove`, `clearInLayoutFlags`.
- `src/core/session.js` — `this.freeFlow = true;` (varsayılan açık), `this.lockPage = false;`.
- `src/core/autosave.js` — `freeFlow` kaydı eklendi.
- `src/core/freeOps.js` — `makeFree` / `unfree` fonksiyonları `freeFlow` açıkken `b.inLayout` bayrağı ile, kapalıyken mevcut `b.free` bayrağı ile çalışacak şekilde güncellendi (`freeFlow` açıkken `unfree` diğer serbest ögelerle çarpışma kontrolünü yok sayar).
- `src/model/clamp.js` — `planMove` (`forceFree`, `isFree`) ve `planMagnetMove` (`isFree`) opsiyonel parametreleri eklendi (varsayılan davranış değişmedi).
- `src/core/controller.js` — `move` ve `unfree` işlemleri `isFreeFlowOn` / `isBlockFree` ile bağlandı.
- `src/ui/workspace/interactions.js` — sürükleme ve mıknatıs kararları `isBlockFree` kullanıyor.
- `src/ui/workspace/contextMenu.js` — sağ tık etiketleri (`Düzene dâhil et` / `Serbest hareket ettir` / `Düzene geri al`) ve `Katman` alt menü etkinliği `isFreeFlowOn` / `isBlockFree` ile güncellendi.
- `src/ui/ribbon/ribbonDefs.js` — `flow` grubu `['freeFlow', 'magnet', 'bgLock']` (`freeObj` ikonu); `lockPage` kaldırıldı, `bgLock` `pageBg` grubundan taşındı.
- `src/main.js` — `freeFlow` geri yükleme, `cmdState`, `cmd` (`freeFlow`, `makeFree`, `unfree`).
- `src/i18n/tr.js`, `src/i18n/en.js` — `freeFlow`, `tipFreeFlow`, `freeFlowOn`, `freeFlowOff`, `ctxIncludeInLayout` eklendi (`813/813` 1:1).
- `tests/fix140FreeFlow.test.mjs` *(yeni)* — 5/5 test.
- `tests/moduRibbonStep2.test.mjs`, `tests/fix130BackgroundLockGhostLayer.test.mjs` — `bgLock` ve `flow` sırası güncellendi.

## Doğrulama
- İlk tam paket: `node --test tests/*.test.mjs` → 812 test, 803 geçti, 2 hata (`fix130` eski grup assertion'ı, `fix137.4` eksik `loadStd14()` + sıkışık sentetik `xs`), 7 atlandı.
- Düzeltme sonrası hedefli doğrulama: `node --test tests/fix130BackgroundLockGhostLayer.test.mjs tests/fix137EditorAndExport.test.mjs tests/fix140FreeFlow.test.mjs tests/moduRibbonStep2.test.mjs tests/step1Ux.test.mjs` → **26/26 geçti, 0 hata**.
- `I18N_SYNC: true 813/813`.
- Not: `src/main.js` (724) ve `src/ui/workspace/interactions.js` (705) önceden de >700 satırdı; odak dışı bölme yapılmadı.
