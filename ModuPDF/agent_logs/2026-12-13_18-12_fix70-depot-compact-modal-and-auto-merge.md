# fix70: DEPO Kompakt 2 Sütunlu Pencere (Taşmasız/Kaydırmasız) ve Çoklu Blok Otomatik Birleştirme
- **Timestamp:** 2026-12-13 18:12 (local time)
- **Agent / Session:** Antigravity
- **User Goal:**
  1. DEPO "Boş sayfalara otomatik yerleştir" penceresinde alt seçenekler açıldığında (`Sıkı -> Boyut`, `Otomatik soru numarası ekle`) `"Boş sayfalara yerleştir"` butonunun görünmez olması ve kaydırılamaması sorununu çözmek; pencereyi aşağı kaydırmaya gerek kalmayacak kadar kompakt yapmak.
  2. Kullanıcı önceden `"Birleştir"` dememiş olsa bile birden fazla bloğu seçip `"Depola"` (`Ctrl+D`) dediğinde bunların otomatik tek blok olarak birleşip DEPO'ya girmesi; otomatik soru numaralarının (`1. 2. 3. 4.`) ise soru bloğundan tamamen bağımsız ayrı blok olarak kalması.
- **Root Cause:**
  - `depotPackModal.js` gövdesi `modal-body` sınıfını ve `flex: 1 1 auto; min-height: 0; overflow-y: auto;` kurallarını taşımıyordu; dikeyde tüm bölümler tek sütun alt alta dizildiği için seçenekler açıldığında `.modal-foot` (`"Boş sayfalara yerleştir"`) `max-height: 92vh; overflow: hidden;` sınırı altında kesiliyordu.
  - `depotCommands.js` `addSelectionToDepot` çoklu blokları ayrı ayrı dizi olarak saklıyordu.
- **Changes Made:**
  - `src/ui/modals/depotPackModal.js`, `src/styles/depot.css` — Pencere `616px` genişlikte **kompakt 2 sütunlu** (`.dp-grid`) düzene alındı (tüm seçenekler aynı anda açıkken bile ~420px yükseklikle kaydırmasız sığar); güvenlik ağı olarak `modal-body dp-modal-body` (`flex: 1 1 auto; min-height: 0; overflow-y: auto`) ve çekmece listesine `.dp-list { min-height: 0 }` eklendi.
  - `src/app/depotCommands.js` — `addSelectionToDepot` çoklu seçimde kaynak sayfayı değiştirmeden geçici kopya üzerinde `mergeBlocks` çalıştırarak tek birleşik `group` bloğu olarak DEPO'ya kaydeder; `autoPackDepot` içindeki soru numarası blokları (`1.`, `2.`, ...) tamamen bağımsız ayrı `inserted` blok olarak kalır.
  - `tests/fix68GlyphBakeMoveAndDepotUx.test.mjs` — Kompakt 2 sütunlu modal + çoklu blok otomatik birleştirme + bağımsız soru numarası doğrulama testleri eklendi.
- **Verification & Results:**
  - `node --test tests/fix68... tests/fix67... tests/fix66... tests/fix69...` — `14/14` passed.
  - `OVER700: []`, `I18N_SYNC: true 497 497`.
- **Next / Open Items:** Kullanıcıdan gerçek kullanım geri bildirimi bekleniyor.
