# fix155b — Yüzer Araç Çubuğu Dikey Yükseklik ve İkon Büyütme

- **Tarih / Saat:** 2026-12-20 18:45
- **Oturum / Ajan:** Antigravity (ModuPDF v1.0)

## 1. Değişiklikler
- **[src/styles/blocks.css](file:///f:/İndirilenler/ModuPDF/ModuPDF%20by%20Owari%20(v%201.0)/src/styles/blocks.css)**:
  - Yüzer araç çubuğu (`.ftb-card` ve `.ftb-stack`) yüksekliği `52px → 58px`, `.ftb-mini` yüksekliği `25px → 28px`, `.ftb` dikey padding `4px → 5px` olarak hafifçe büyütüldü.
  - Kart ikonları `.ftb-card .icon` `17px → 20px`, mini ikonlar `.ftb button.ftb-mini .icon` `15px` yapıldı.
  - Tüm metin boyutları (`11px`) ve genişlikler sabit tutuldu.

## 2. Testler
- `node --test tests/fix151.test.mjs tests/fix68*.test.mjs`: tümü geçti.
