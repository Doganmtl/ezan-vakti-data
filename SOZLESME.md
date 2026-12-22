# v1 veri sözleşmesi (GitHub Pages `docs/v1`)

Bu belge mobil okuyucuların (iOS PR #5, Android PR #6 ve yayındaki sürümler) bağlı olduğu biçimi sabitler.
Alan silme, yeniden adlandırma veya biçim değiştirme yasaktır; yalnız **ek alan** eklenebilir (okuyucular bilinmeyen alanları yok sayar).

## Zaman damgaları
- `guncelleme` alanları **UTC, ISO 8601, `Z` sonekli** yazılır: `2026-11-19T08:49:17.694Z` (milisaniye isteğe bağlı).
- Ofsetli biçim (`+03:00`) üretilmez; okuyucular yine de kabul etmelidir (Android API 26+ dahil).
- Bir vakit dosyasının `guncelleme` değeri, **o dosyanın kaynaktan son kez başarıyla alındığı** çalışmanın zamanıdır. Kaynaktan yenilenemeyen dosyaya yeni zaman damgası verilmez (yayın doğrulaması bunu zorlar).
- Mobil kural (v1 okuyucular): `guncelleme` 14 günden eski veya 5 dakikadan fazla ilerideyse yeni dosya reddedilir ve geçerli yerel önbellek korunur (üçüncü taraf yedek sağlayıcı yoktur; v2 okuyucular D13 politikasını uygular).

## Tarih biçimleri (bilinçli fark)
| Dosya | Alan | Biçim |
|---|---|---|
| `vakitler/{ilceId}.json` | `gunler[].t` | `GG.AA.YYYY` (Diyanet kaynak biçimi) |
| `gunluk.json` | `gunler[].t` | `YYYY-AA-GG` |
| `dini-gunler.json` | mevcut biçim korunur | değiştirilmez |
Tarihler Türkiye takvim günüdür (Europe/Istanbul); geçersiz takvim günü (31.11) ve tekrar reddedilir.

## Dosyalar
- `iller.json`: `[{id, ad}]`, 81 il (Türkiye: 973 idari ilçe, mobilde 868 benzersiz `vakitIlceId`, Data'da 869 fiziksel vakit dosyası — `9676` KONYA geriye uyumluluğu dahil).
- `ilceler/{ilId}.json`: `[{id, ad}]`. **Kimlikler kalıcıdır**: kaynakta kaybolan ilçe listede kalır; yeni kimlik yalnız `eslesme/onayli-gecisler.json` ile eklenir. Ad güncellenebilir.
- `vakitler/{ilceId}.json`: `{guncelleme, gunler:[{t, v:[imsak, gunes, ogle, ikindi, aksam, yatsi], h?}]}`. `v` 6 adet `HH:MM`, kesin artan. Yeni yazılan dosya bugün..bugün+14 kesintisiz içerir. Dosya hiç olmayabilir (sınıf `eksik`).
- `meta.json`: `{guncelleme, kaynak, ilSayisi, ilceSayisi, guncellenenIlce, aynayaBirakilanIlce, durum, uyarilar}` *(`aynayaBirakilanIlce` v1 geriye uyumluluk anahtarıdır; üretimde 0)*.
  - `durum` (ek alan, 2026-11-27): `{basarili: sayı, yedek, kisaKapsam, tukenmis, eksik, bilinenEksik: [id]}`
    - `basarili`: bu çalışmada kaynaktan alındı, `guncelleme` = meta `guncelleme`.
    - `yedek` *(v1 geriye uyumluluk sınıf anahtarı; üçüncü taraf sağlayıcı değildir)*: bu çalışmada yenilenmedi; eski resmî dosya bugün..+7 kapsıyor, dokunulmadı, eski damgası duruyor.
    - `kisaKapsam`: alınamadı; eski dosya bugün ve yarını kapsıyor ama 7 günden kısa, dokunulmadı.
    - `tukenmis`: alınamadı; eski dosya bugün/yarın için geçersiz, dokunulmadı (uygulama reddeder).
    - `eksik`: alınamadı ve dosya yok.
    - `bilinenEksik`: bilinçli istisna listesi *(tarihsel örnek: 33292 — üretimde çözüldü, güncel liste boştur)*; oranlara girmez.
  - Eşikler (D06 A'+C, onaylı): yalnız bu çalışmada denenen ilçeler üzerinden — kaynak hatası > max(1, %2) veya `tukenmis`+`eksik` > %1 (başka başarı varsa en az 1) ya da başarılı ilçe yoksa hiçbir dosya yazılmaz. `planliBekleyen` yayını engellemez.
  - `kullanilabilirlik` (ek alan): `{kritikUyari, turkiyeKullanilamaz, bekleyenKullanilamaz, sinir}`; Türkiye geneli kullanılamaz > %1 ise uyarı, engel değil.
  - Sınıflar mobil kuralıyla aynıdır: kullanılabilir = bugün+yarın kapsanıyor VE `guncelleme` 14 günden yeni.
  - D24 sayaç ayrımı (29.11.2026): DateRange çalışması `dateRange` özetini yazar (`guncelleme`, `guncellenenIlce`, `durum`, `dilim`, `sozlesme2`, `resmiIstek`). Sonraki Monthly çalışmaları kökteki `guncellenenIlce` ve `durum` alanlarını bu DateRange özetinden korur; 30 ilçelik doğrulama, yıllık toplama sayacını 30/839 olarak değiştirmez. Bunlar son DateRange çalışmasının sayaçlarıdır; bütün yıllık dosyaların toplamı operasyon raporunda dosyalardan hesaplanır.
  - `monthlyDogrulama` aynı alanlarla son Monthly çalışmasının bağımsız özetidir. Kök `uc`, `guncelleme`, `dilim`, `resmiIstek`, `sozlesme2`, uyarı ve kullanılabilirlik alanları son çalışmayı gösterir. `uc=Monthly` olduğunda yayın kararı ve operasyon raporunun çalışma sayaçları `monthlyDogrulama.durum` üzerinden hesaplanır. Eski biçimde bu alan yoksa kök `durum` kullanılır. DateRange, son Monthly özetini de korur. Önceki DateRange özeti bulunmayan Monthly çalışması yıllık sayı uydurmaz ve eski kök sayaç davranışını sürdürür.
- `gunluk.json`, `uzaktan.json`, `dini-gunler.json`: biçim değişmedi.

## Kaynak ve eşleme
- `eslesme/ilce-kimlikleri.json`: v1 ilçe kimliği → `v1` ve `resmi` (Awqat cityId). `resmi=null` doğrulanmamış demektir; v1 kimliği asla değişmez. 8. turda 869/869 doğrulandı (resmi = v1 kimliği); kayıt başına `dogrulama.kaynak` (run'lar), `resmiAd` (Türkçe büyük harf), varsa `resmiAdHam`; tablo düzeyinde `tamEslesme {butunluk, kaynaklar, oncekiButunluk, ilRaporButunluk}`. Kanıtlar `eslesme/kanit/` (yalnız public run meta verisi ve rapor satırı).
- Resmi API sözleşmesi: `config/awqat-sozlesme.json` (üretimde Diyanet Awqat Salah API ile aktiftir; D24 kuralları geçerlidir).
- `meta.kaynak` resmi modda "T.C. Diyanet İşleri Başkanlığı (Awqat Salah resmi API)" olur; dosya biçimi değişmez.

## Sözleşme 2
Geriye uyumlu genişleme (resmi yıllık veri, doğrulama alanları, içerik sürümü): [SOZLESME-2.md](SOZLESME-2.md). v1 alanları ve okuyucu uyumluluğu değişmez.
