# Teknik mimari — data

Node.js 24+, GitHub Pages https://doganmtl.github.io/ezan-vakti-data. `scripts/guncelle.mjs`, `scripts/yayin-dogrula.mjs`, `scripts/gunluk.mjs`, `scripts/publish-data.sh`; `test/sahte-kaynak.mjs`; `docs/v1/meta.json`, `iller.json`, `ilceler/`, `vakitler/`, `gunluk.json`, `dini-gunler.json`, `uzaktan.json`. Türkiye vakit kaynağı Diyanet Awqat Salah resmî API'sidir (`VERI_KAYNAGI=resmi` varsayılan); üçüncü taraf ayna kaldırıldı, `SOURCE_URL` yalnız yerel loopback test sunucusunu kabul eder. Kapsam: 81 il, 973 idari ilçe, mobilde 868 benzersiz `vakitIlceId`, Data deposunda 869 fiziksel vakit dosyası (`9676` KONYA geriye uyumluluk için korunur). Mobil istemciler yalnızca statik JSON ve yerel önbellek kullanır; haricî yedek sağlayıcı yoktur.

## Veri akışı
Diyanet Awqat Salah resmî API → Node güncelleme/doğrulama (`scripts/yayin-dogrula.mjs`) → GitHub Pages v1/sözleşme 2 JSON → mobil `StaticDataProvider` + yerel önbellek → UI, widget ve bildirim. D32 gereği hizmet yalnızca Türkiye kapsamındadır; üçüncü taraf fallback yoktur. Resmi API kimlik bilgileri yalnızca `awqat-uretim` GitHub ortamındadır; mobil istemciye gömülmez. JSON sözleşmesi değişirse iki mobil istemciyle geriye uyumluluk testi zorunludur.

## Riskler
Veri eskimesi, eksik gün, saat dilimi, cihaz bildirim kısıtları, dış kaynak kesintisi. 869/869 fiziksel vakit dosyası (Mihalgazi `33292` dahil) resmî yıllık kaynakla aktiftir.

## CI ve GitHub Actions (5 depo YAML + 1 yerleşik GitHub Pages = 6 aktif akış)
- **4 veri/kota YAML'ı ortak `veri-guncelleme` concurrency grubundadır (`cancel-in-progress: false`):**
  - `guncelle.yml` (DateRange): 02:13, 10:13, 20:43 TSİ + manuel; `RESMI_TOPLAM_ISTEK_SINIRI=110`, `GUNLUK_ISTEK_TAVANI=yok`, `SITE_SAGLAMA=1`; `main` ve `kota-defteri` dallarına yazar.
  - `guncelle-aylik.yml` (Monthly): 06:23 TSİ + 09:03 / 21:08 TSİ yakalama (`kontrol` işi `monthly-bugun.mjs` ile bugünün zamanlanmış kaydı varsa atlar; manuelde ve okunamayan defterde engellemez) + manuel; `RESMI_TOPLAM_ISTEK_SINIRI=40`, `TUTMA_UYUSMAZLIK=evet`, `SITE_SAGLAMA=1`; `main` ve `kota-defteri` dallarına yazar.
  - `gunluk.yml` (Yalnız resmî Cuma ve Bayram hutbesi): normal haftada Perşembe 18:00 – Cuma 09:00 TSİ arası saatlik koşullu denemeler + Cuma 05:00 TSİ ana kontrol (`scripts/hutbe-kontrol.mjs` ile erken çıkış) + `docs/v1/dini-gunler.json` kaynaklı 2027 Bayram 1. Günleri (`09.03.2027`, `16.05.2027`; 2027 sonuna kadar) + manuel; `dinhizmetleri.diyanet.gov.tr` resmî hutbesini (`--yalniz-hutbe`) günceller, eski günlük arşivi korur, aynı güne denk gelen Cuma/Bayram hutbelerini ezmez; web proxy, Awqat `DailyContent`, Awqat kimlik bilgileri ve `kota-defteri` kullanmaz; yalnız `main` dalına (`docs/v1/gunluk.json`) yazar. (Günün ayeti, hadisi ve duası mobil yerel kütüphanelerden sağlanır.)
  - `kota-oku.yml`: yalnızca manuel (`kota` | `teshis`), `contents: write` ile yalnız `kota-defteri` dalına yazar (`main`'e yazmaz).
- **1 çevrimdışı test YAML'ı (`veri-guncelleme` concurrency grubu DIŞINDA):**
  - `offline-tests.yml`: `pull_request` (`branches: [develop, main, 'feature/**']`, `paths: ['scripts/**', 'test/**', 'eslesme/**', 'config/**', '.github/workflows/**']`), `contents: read`, secret/environment kullanmaz. Yalnız kök `.md` değişiklikleri depo YAML testini tetiklemez.
- **+1 yerleşik GitHub Pages akışı (`pages-build-deployment`):** `main` yayınından sonra `docs/` içeriğini GitHub Pages'e sunar. (7 eski tek seferlik workflow `disabled_manually` durumundadır.)

Bu belge ön incelemeye dayanır; ayrıntılı kaynak ve gerçek cihaz doğrulaması görev bazında yapılır.

## Kapsam kaydı (15 Aralık 2026, Doğan)
Yurt dışı namaz vakti operasyonu kalıcı olarak sonlandırılmış ve aktif sistemden tamamen kaldırılmıştır. Sistem yalnızca Türkiye (81 il, 973 idari ilçe, mobilde 868 benzersiz `vakitIlceId`, Data deposunda 869 fiziksel vakit dosyası — `9676` KONYA dahil) kapsamında çalışır.
