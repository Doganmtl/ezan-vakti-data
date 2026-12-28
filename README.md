# ezan-vakti-data

> **Kapsam Kaydı (15 Aralık 2026, Proje Sahibi Kararı — Doğan):** Yurt dışı namaz vakti operasyonu kalıcı olarak sonlandırılmış ve aktif sistemden kaldırılmıştır. Ezan Vakti yalnızca Türkiye'nin **81 ili ve 973 idari ilçesi** (mobilde **868** benzersiz `vakitIlceId`, Data deposunda **869** fiziksel namaz vakti dosyası — `9676` KONYA geriye uyumluluk dosyası dahil) için hizmet sunar.

Ezan Vakti uygulamasının kullandığı namaz vakti verisi. Türkiye'deki 81 il ve tüm ilçelerin vakitleri
T.C. Diyanet İşleri Başkanlığı Awqat Salah resmî API verisinden **zamanlanmış otomasyonlarla** üretilir ve GitHub Pages
üzerinden ücretsiz yayınlanır. Uygulama vakitleri yalnızca buradan okur: kullanıcı başına giriş, jeton
veya sunucu masrafı yoktur.

## Nasıl çalışır
1. Depoda **5 YAML iş akışı** ve **1 yerleşik GitHub Pages akışı** (toplam 6 aktif akış) çalışır:
   - `guncelle.yml` (DateRange yıllık yenileme): 02:13, 10:13, 20:43 TSİ + manuel (en çok 110 HTTP).
   - `guncelle-aylik.yml` (Monthly doğrulama): 06:23 TSİ + 09:03 / 21:08 TSİ yakalama + manuel (en çok 40 HTTP; zamanlanmış koşuda bugünün kaydı varsa atlanır).
   - `gunluk.yml` (Yalnız resmî Cuma ve Bayram hutbesi): normal haftada Perşembe 18:00 – Cuma 09:00 TSİ arası saatlik koşullu denemeler + Cuma 05:00 TSİ ana kontrol (erken çıkışlı) + 2027 resmî Bayram 1. Günleri (`09.03.2027`, `16.05.2027`) + manuel (`dinhizmetleri.diyanet.gov.tr`, `--yalniz-hutbe`, 0 Diyanet Awqat kotası/secret/defter; günün ayeti, hadisi ve duası mobil yerel kütüphanelerden sağlanır).
   - `kota-oku.yml` (yalnız manuel, yalnız `kota-defteri` dalına yazar) ve `offline-tests.yml` (PR çevrimdışı testleri; `veri-guncelleme` concurrency grubu dışında).
2. `scripts/guncelle.mjs` mevcut onaylı il/ilçe haritası (`eslesme/ilce-kimlikleri.json`) üzerinden Diyanet Awqat Salah resmî vakitlerini doğrular (6 vakit, geçerli saat, sıralı, D28/D30/D25 korumaları) ve `docs/v1/` altına yazar.
3. Bağımsız doğrulayıcı (`scripts/yayin-dogrula.mjs`) ve `scripts/publish-data.sh` korumaları geçerse değişiklikler `main` dalına fast-forward kaydedilir; yerleşik GitHub Pages yeni dosyaları yayınlar.

**Güvenlik ağı:** 81 il gelmezse ya da ilçelerin %2'sinden fazlası alınamazsa hiçbir dosya değiştirilmez, iş akışı kırmızıya düşer ve GitHub size e-posta atar.
Yayındaki veri her ilçe için en az 2 hafta ileriyi kapsadığından, sorunu çözmek için zamanınız olur.

## Dosyalar
| Yol | İçerik |
|---|---|
| `docs/v1/iller.json` | `[{ "id": 506, "ad": "ANKARA" }, …]` |
| `docs/v1/ilceler/{ilId}.json` | `[{ "id": 9206, "ad": "ANKARA" }, …]` |
| `docs/v1/vakitler/{ilceId}.json` | `{ "guncelleme": "…", "gunler": [{ "t": "18.11.2026", "v": ["06:03","07:30","12:39","15:14","17:38","19:00"], "h": "9 Cemaziyelahir 1448" }] }` |
| `docs/v1/meta.json` | Son güncelleme zamanı, il/ilçe sayısı, uyarılar |
| `docs/v1/uzaktan.json` | Uzaktan kapatma anahtarları (elle düzenlenir, aşağıya bakın) |

`v` sırası: İmsak, Güneş, Öğle, İkindi, Akşam, Yatsı. Kimlikler Diyanet'in il/ilçe kimlikleridir.

## Uzaktan kapatma (`docs/v1/uzaktan.json`)
Bir hak sahibi şikâyet ederse ilgili bölüm, uygulama güncellemesi beklemeden kapatılabilir.
`kapali` listesine anahtarı yazıp kaydetmek yeterli; uygulamalar (Android ve iOS) bir sonraki açılışta
o bölümü gizler. Açmak için anahtarı listeden silin.

| Anahtar | Kapatılan bölüm |
|---|---|
| `gunluk` | Günün ayeti, hadisi ve duası |
| `hutbe` | Cuma hutbesi kartı |
| `esma` | Günün Esması ve 99 isim listesi |
| `tesbihat` | Namaz tesbihatı rehberi ve namaz sonrası dualar |
| `ezanSesi` | Ezan kaydı (bildirimler varsayılan sesle gelir) |

Örnek: `"kapali": ["ezanSesi", "gunluk"]`. Dosya okunamazsa uygulama son bildiği ayarla devam eder.

## Bakım
- **Elle güncelleme:** Actions → "Vakitleri güncelle (resmi yıllık — DateRange)" veya "Vakitleri doğrula (resmi — Monthly)" → Run workflow (Doğan onayıyla).
- **Resmi API:** Zamanlanmış iş akışları Diyanet Awqat Salah resmî API'sini D24 kota ve `awqat-uretim` ortam korumalarıyla kullanır; üçüncü taraf ayna kaldırılmıştır.
- GitHub, 60 gün boyunca etkinlik olmayan public repolarda zamanlanmış iş akışlarını durdurabilir.
  Bu iş akışı her çalıştığında commit attığı için normalde sorun olmaz; Actions sekmesinde uyarı
  görürseniz "Enable workflow" demeniz yeterli.
- Kaynak: Diyanet Awqat Salah resmî API (`VERI_KAYNAGI=resmi`); üçüncü taraf ayna kaldırıldı. Kaynak değişirse yalnızca
  `scripts/guncelle.mjs` değişir; uygulama ve dosya biçimi aynı kalır.

## Yerel test (yalnız çevrimdışı teknik testler)
Hukuki test (`test/gizlilik.test.mjs`) kapsam dışındadır; aşağıdaki komut yalnızca teknik testleri `test/yardimci/ag-koruma.mjs` ağ koruması ve yerel `GIT_ALLOW_PROTOCOL=file` kısıtıyla çalıştırır (boş seçimde hata verir, Linux/macOS ve Windows uyumludur):
```bash
node --input-type=module -e "import { execFileSync } from 'node:child_process'; import { readdirSync } from 'node:fs'; import assert from 'node:assert/strict'; const selected = readdirSync('test').filter((f) => f === 'gizlilik.test.mjs' ? false : f.endsWith('.test.mjs')).map((f) => 'test/' + f).sort(); assert(selected.length > 0, 'Teknik test bulunamadi'); assert.equal(selected.includes('test/gizlilik.test.mjs'), false); execFileSync(process.execPath, ['--import', './test/yardimci/ag-koruma.mjs', '--test', ...selected], { stdio: 'inherit', env: { ...process.env, GIT_ALLOW_PROTOCOL: 'file' } });"
node scripts/eslesme-dogrula.mjs
```
*(Üçüncü taraf ayna üretimde kaldırılmıştır; `test/sahte-kaynak.mjs` yalnızca yerel `127.0.0.1` loopback testlerinde kullanılır.)*
