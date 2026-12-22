# fix141 — Arka Plan Kilidi Rozeti Üst Katmanda ve Her Zaman Köşe İçinde

- **Tarih:** 2026-12-19 00:30 (Europe/Istanbul, UTC+3)
- **Kapsam:** `F:\İndirilenler\ModuPDF\ModuPDF by Owari (v 1.0)`
- **Durum:** Tamam; ilgili testler 0 hata.

## Kök Neden
- `.bg-lock-badge` doğrudan `.block.bg-locked` elemanının içine ekleniyordu; üst blokların `z-index` değeri (`.blocks` içinde `3–28`) kilitli arka plan bloğunun `z-index` değerinden (`0–2`) büyük olduğu için rozet kendi stacking context'i içinde sıkışıp altta kalıyordu.
- `bgLockBadgeInside()` yalnızca büyük veya sayfa üstüne yakın bloklarda `true` dönüyor, diğer bloklarda rozeti dışarı (`top: -32px`) koyuyordu.

## Yapılan Değişiklikler
- `src/ui/workspace/pageView.js`: `this.bgLockLayerEl` (`.bg-lock-layer`) doğrudan `.page` içine `this.blocksEl` sonrasına eklendi; `syncBlocks` ve `purge` içinde `pruneBgLockBadges` çağrıldı.
- `src/ui/workspace/bgLockBadge.js`: `bgLockBadgeInside()` artık her zaman `true` döner; rozet `view.bgLockLayerEl` içine eklenir ve her zaman bloğun sol üst köşesinin içinde konumlanır (`inset = clamp(0..8, (min(w,h)*z - 28)/2)`).
- `src/styles/blocks.css`: `.bg-lock-layer` (`z-index: 25`, `pointer-events: none`) tüm `.block` ögelerinin üstünde, `canvas.orig` (`30`), rehber/seçim/menü/modal katmanlarının altında konumlandı.

## Doğrulama
- `node --test tests/fix130BackgroundLockGhostLayer.test.mjs tests/fix136UxAndErase.test.mjs tests/fix140FreeFlow.test.mjs` → **23/23 geçti, 0 hata**.
- `BG_LOCK_BADGE_CHECK: OK`.
