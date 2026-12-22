# PDF Flow by Owari — Web / SaaS Yayın Rehberi

## 1. Üretim Paketi Oluşturma (`dist/`)
Harici bir derleyici veya `npm` paketi kurmadan Node 20+ ile kaynak haritasız, tek dosya küçültülmüş üretim paketi üretilir:

```bash
node tools/buildDist.mjs
```

Bu komut `dist/` altında şu dosyaları üretir ve sözdizimini (`node --check`) doğrular:
- `dist/app.min.js` — Tüm `src/**/*.js` modülleri ve simgeler yorumsuz, kaynak haritasız tek pakete derlenir.
- `dist/paddleWorker.min.js` — OCR web worker paketi.
- `dist/app.min.css` — Tüm arayüz stilleri birleştirilmiş ve küçültülmüş hâlde.
- `dist/index.html`, `coi-serviceworker.js`, `assets/`, `vendor/` ve `build-manifest.json`.

> **Not:** Yerel masaüstü sürümü (`PDF Flow by Owari.bat` ve `launch.mjs`) bundan tamamen bağımsızdır ve çevrimdışı çalışmaya devam eder.

---

## 2. SaaS Sunucusunu Başlatma
SaaS sunucusu yalnızca `dist/` klasörünü servis eder; kaynak kodlarına (`src/`, `tools/`, `server/`, `tests/`) erişimi kesin olarak engeller ve tüm yanıtları `COOP` / `COEP` + `CSP` başlıklarıyla döner:

```bash
export SAAS_SECRET="cok-guclu-rastgele-oturum-anahtari"
export SAAS_ADMIN_KEY="OWARI-ADMIN-2026"
export PORT=8080
node server/saasServer.mjs
```

### Ortam Değişkenleri
- `SAAS_SECRET`: HMAC-SHA256 oturum çerezi imza gizli anahtarı (üretimde mutlaka sabit bir sır verin).
- `SAAS_ADMIN_KEY`: Yönetici / Pro lisans erişim anahtarı.
- `SAAS_REQUIRE_AUTH`: `true` (varsayılan) iken kullanıcı açılışta lisans anahtarı girmek zorundadır; `false` yapılırsa anonim `free` kotasıyla açılır.
- `PORT` / `HOST`: Varsayılan `0.0.0.0:8080`.

---

## 3. Planlar ve Kota Yapısı (`server/saasAuth.mjs`)
- **`free`**: Günlük 5 dışa aktarma, 10 OCR sayfası; `docx` kapalı.
- **`pro`**: Günlük 500 dışa aktarma, 1000 OCR sayfası; `docx` ve toplu OCR açık.
- **`admin`**: Sınırsız yüksek kota; tüm özellikler açık.

## 4. Nginx / Reverse Proxy Notları
`saasServer.mjs` tüm güvenlik ve WASM çoklu iş parçacığı başlıklarını (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`) kendisi gönderir. HTTPS arkasına aldığınızda proxy katmanında bu başlıkların ezilmediğinden emin olun ve büyük `.onnx` / `.wasm` dosyaları için proxy zaman aşımını yeterli tutun.
