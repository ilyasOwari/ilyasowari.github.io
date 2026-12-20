# fix74: Seçili Görsel Altında Kalan Canlı Metin Sketch (Taslak Çizgi) Önizlemesi Onarımı
- **Timestamp:** 2026-12-13 20:50 (local time)
- **Agent / Session:** Antigravity
- **User Goal:** Üstünde metin olan bir resme/görsele tıklandığında metnin tamamen gizlenmesi yerine eskisi gibi üstte kesik çizgili sketch (`sel-text-outline`) olarak görünmesi.
- **Root Cause:** `fix73` içinde saf canlı metin bloklarının `zTier` değeri `3`'ten `4`'e yükseltildi (`pageView.js:337`), ancak `src/ui/workspace/selOutline.js:22,27` hâlâ `rec.zTier === 3` kontrolü yapıyordu; bu yüzden seçilen görselin altında kalan `zTier === 4` canlı metin blokları için sketch kopyası üretilemiyordu.
- **Changes Made:**
  - `src/ui/workspace/selOutline.js` — Saf canlı metin (`zTier === 4`) ve alt katmandaki görsel tarafından örtülen karma metin (`zTier === 3 && srec.zTier < 3`) blokları için sketch kopyası üretilecek şekilde güncellendi; dinamik `ghostZ` (`Math.max(16, selZ + 1)`) eklendi.
  - `tests/fix74SelOutlineTextSketch.test.mjs` — `zTier = 4` canlı metnin seçili görsel (`zTier = 1`) üstünde sketch olarak çizildiğini doğrulayan regresyon testi eklendi.
- **Verification & Results:**
  - `node --test tests/fix74SelOutlineTextSketch.test.mjs` — `1/1` passed, `OVER700: []`.
