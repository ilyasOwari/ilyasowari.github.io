# 2026-12-20 20:02 — `fix159b`: Normal Ağırlıklı Fontların `fontMatch` Alias Eşleşmesinde Black/Bold Fonta Düşmesinin Engellenmesi

## (a) Zaman Damgası ve Oturum Özeti
- **Tarih / Saat:** 2026-12-20 20:02
- **Ajan / Oturum:** Antigravity (`fix159b`)

## (b) Kullanıcı Hedefi ve Çözülen Sorun
`fix159` sonrasında `MEB İNGİLİZCE SORULAR.pdf` Sayfa 1'deki `1 - Friendship ... ünitelerini kapsamaktadır.` bloğu `Düzenle`'de normal incelikte açılmasına rağmen, son satıra yeni harf (`NH`) eklenip **Uygula** denildiğinde yalnızca düzenlenen satırlar yine kalın/siyah çıkıyordu.

## (c) Kök Neden
`src/engines/text/fontMatch.js` içindeki `matchFont(info)` ham `info.baseFont` (`SATKBE+Aptos-Black`) metnini alias aramasına soktuğu için, `info.style.weight` `400` olarak düzeltilmiş olmasına rağmen `ArchivoBlack-Regular.ttf` (`weight: 900`, aliases içinde `'black'`) `+60` puan alias bonusu alarak `Carlito-Regular.ttf` (`weight: 400`) yerine seçiliyordu.

## (d) Değiştirilen Dosyalar
- `src/engines/text/fontMatch.js`: `st.weight < 600` (normal/ince font) iken `f.weight >= 700` (Bold/Black/Heavy) yedek fontlara alias `+60` puanı verilmesi engellendi (`weightMismatch`). Böylece `SATKBE+Aptos-Black` (`weight: 400`) doğrudan `Carlito-Regular.ttf` ile eşleşir.
- `src/engines/pdf/fonts.js`: Hatalı kalın etiketli CFF font `weight = 400`'e çekildiğinde `info.style.clean` alanındaki yanıltıcı `-Black`/`-Bold` son eki de temizlendi.
- `tests/fix159.test.mjs`: `fix159.5` testine `matchFont(aptosBlack)` ve `applyTextEdit` (`ünitelerini kapsamaktadır.NH`) çıktı run'larının `Black`/`Bold` içermediği doğrulaması eklendi.

## (e) Çalıştırılan Testler ve Sonuçlar
- `node --test tests/fix159.test.mjs tests/fix149.test.mjs tests/fix125.test.mjs tests/fix124.test.mjs tests/fix93FallbackFontSelection.test.mjs` → **11/11 geçti, 0 hata**
- `MEB` S1 `matchFont(SATKBE+Aptos-Black)` → `Carlito-Regular.ttf` (`weight: 400`).

## (f) Kalan Bilinen Konular / Sonraki Adım
- Yok.
