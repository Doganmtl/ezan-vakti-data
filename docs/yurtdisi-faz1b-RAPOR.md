# Yurt dışı Faz 1B — GeoNames katalog ve çevrimdışı Diyanet eşleme raporu

Tarih: 4 Aralık 2026. Dal: feat/yurtdisi-faz1b-resmi-esleme. Taban: origin/main 09530cf186929897fdb0219daa29319cb3f4def2 (görev başında fetch edildi). Görev sahibi: Codex; Android/iOS değiştirilmedi.

## Sonuç

21 ülke, 402 GeoNames admin1 bölgesi ve 20715 cities5000 yerleşimi üretildi. 4164 mevcut Diyanet kimliğinin 3210 adedi GeoNames koordinatlı çapa oldu; 954 adedi ad eşleşmesi bulunamadığı için açık bırakıldı. 3192 doğrudan ve 17312 yakın-konum yerleşimi; 211 eşleşmeyen yerleşim. Çapraz IANA/DST ihlali 0, kırık vakitIlceId 0.

Bu çalışma namaz vakti hesaplamaz, mevcut vakit üretim hattını veya mobil sağlayıcıyı bağlamaz. Ham Diyanet kataloglarının üzerine yazmaz. Yeni çıktılar yalnız docs/v1/yurtdisi/resmi/ altındadır. Yakın-konum eşlemesi Diyanet'in o yerleşim için ayrı vakit yayımladığı veya aynı vaktin tam doğru olduğu iddiası değildir.

## 21 ülke tablosu

“Resmî” sütunları görevdeki çıktı adlandırmasını izler; kaynak GeoNames admin1/cities5000 alt kümesidir, devletlerin eksiksiz resmî sicili değildir.

| Ülke | Resmî Eyalet | Resmî Şehir | Diyanet Şehir | Çapalanan Diyanet | Doğrudan | Yakın Konum | Eşleşmeyen | Çapraz TZ | Maks Mesafe (km) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Kuzey Kıbrıs Türk Cumhuriyeti (CY) | 6 | 35 | 20 | 11 | 11 | 24 | 0 | 0 | 17.779 |
| Hollanda (NL) | 12 | 584 | 283 | 222 | 221 | 363 | 0 | 0 | 22.311 |
| Azerbaycan (AZ) | 71 | 134 | 38 | 29 | 28 | 106 | 0 | 0 | 74.538 |
| Bosna-Hersek (BA) | 3 | 117 | 47 | 36 | 36 | 81 | 0 | 0 | 64.698 |
| Belçika (BE) | 3 | 686 | 221 | 195 | 195 | 491 | 0 | 0 | 32.892 |
| İsveç (SE) | 21 | 281 | 165 | 131 | 131 | 150 | 0 | 0 | 109.780 |
| Almanya (DE) | 16 | 3111 | 1241 | 999 | 992 | 2119 | 0 | 0 | 75.420 |
| Birleşik Krallık (GB) | 4 | 1915 | 159 | 149 | 149 | 1762 | 4 | 0 | 210.882 |
| Kosova (XK) | 7 | 35 | 15 | 9 | 9 | 26 | 0 | 0 | 31.428 |
| Fransa (FR) | 13 | 2076 | 587 | 387 | 384 | 1691 | 1 | 0 | 226.974 |
| Danimarka (DK) | 5 | 177 | 83 | 56 | 55 | 122 | 0 | 0 | 149.578 |
| Kuzey Makedonya (MK) | 71 | 90 | 35 | 26 | 26 | 64 | 0 | 0 | 37.347 |
| Amerika Birleşik Devletleri (US) | 51 | 7562 | 485 | 465 | 461 | 7012 | 89 | 0 | 249.729 |
| Avusturya (AT) | 9 | 226 | 191 | 83 | 83 | 143 | 0 | 0 | 54.993 |
| Norveç (NO) | 15 | 121 | 86 | 42 | 42 | 78 | 1 | 0 | 210.958 |
| Bulgaristan (BG) | 28 | 138 | 49 | 32 | 32 | 106 | 0 | 0 | 81.525 |
| İsviçre (CH) | 26 | 355 | 147 | 98 | 98 | 257 | 0 | 0 | 35.034 |
| Kanada (CA) | 13 | 1339 | 80 | 70 | 70 | 1201 | 68 | 0 | 248.808 |
| Avustralya (AU) | 8 | 1495 | 216 | 155 | 154 | 1337 | 4 | 0 | 244.562 |
| Suudi Arabistan (SA) | 13 | 144 | 10 | 10 | 10 | 90 | 44 | 0 | 244.715 |
| Birleşik Arap Emirlikleri (AE) | 7 | 94 | 6 | 5 | 5 | 89 | 0 | 0 | 173.104 |
| **Toplam** | **402** | **20715** | **4164** | **3210** | **3192** | **17312** | **211** | **0** | **249.729** |

## Örnek 10 dönüşüm

| Diyanet ham adı → GeoNames NFC adı | vakitIlceId | IANA tz | Yöntem (çapa bulma seviyesi) |
|---|---:|---|---|
| MARKETHARBOROUGH → Market Harborough | 14006 | Europe/London | doğrudan (ulke-nufus) |
| KOLN → Köln | 11019 | Europe/Berlin | doğrudan (ulke-nufus) |
| ZURIH → Zürich | 14547 | Europe/Zurich | doğrudan (ulke-nufus) |
| MUNCHEN → Munich | 11022 | Europe/Berlin | doğrudan (ulke-nufus) |
| MONTREAL → Montréal | 9132 | America/Toronto | doğrudan (tam-eyalet) |
| JONQUIERE → Jonquière | 9128 | America/Toronto | doğrudan (tam-eyalet) |
| SEPT-ILES → Sept-Îles | 9135 | America/Toronto | doğrudan (tam-eyalet) |
| GROSS-GERAU → Groß-Gerau | 10022 | Europe/Berlin | doğrudan (ulke-nufus) |
| LIEGE → Liège | 11917 | Europe/Brussels | doğrudan (ulke-nufus) |
| WURZBURG → Würzburg | 11029 | Europe/Berlin | doğrudan (ulke-nufus) |

“MUNCHEN → Munich” kaynağın name alanıdır. Kaynak bunu İngilizce birincil adla yayımladığı için name alanı yerine alternatif “München” adı sessizce seçilmedi. München/Köln/Zürich ve ayrışmış Unicode girdilerinin NFC korunması ayrıca birim testinde doğrulandı. adYerel alanı kaynak name alanının aynısıdır; preferred-language ad olduğu iddia edilmez.

## Eşleme sözleşmesi

- Tam arama anahtarı + eyalet; kompakt anahtar + eyalet; alternatif ad + eyalet; sonra aynı ülke içinde nüfus önceliği. Eşit nüfusta geonameId; bir yerleşime birden çok çapa düştüğünde seviye, ardından vakitIlceId belirleyicidir.
- Çapa seviyeleri: {"tam-eyalet":827,"ulke-nufus":2351,"kompakt-eyalet":6,"alternatif-eyalet":26}. 69 çapada birden çok aday vardı; adaySayisi ve capaYontemi metadatada saklanır. Bunlar bağımsız coğrafi doğrulama yerine geçmez.
- Çapası olmayan şehirler sadece aynı ülke + birebir aynı IANA tz + aynı yılın dstImzasi ile en yakın çapa içinde eşlenir. Azami gerçek Haversine uzaklığı 250 km. Yuvarlama mesafe kapısından sonra yapılır.
- Farklı IANA kimliği, aynı UTC/DST ofsetlerini verse bile reddedilir. Hatalı beyan edilmiş DST imzası reddedilir. Geçersiz tz, admin1 eksikliği veya uygun çapa yokluğu uydurma kayıt üretmez.
- Latin harf içermeyen boş kompakt anahtarlar indekslenmez; Arapça/Cyrillic adlar boş anahtar üzerinden birbirine bağlanamaz.
- Üretim kapısı, her çıktı vakitIlceId değerini mevcut yerel Diyanet girdisinde ülke/çapa ilişkisiyle yeniden doğrular; çapraz tz/DST, mesafe, admin1 ve ülke sayaçlarını denetler. Eşleşmeyen kayıtta vakitIlceId alanı yoktur.

## Kaynak, lisans ve kapsam sınırları

Kaynaklar: [admin1CodesASCII.txt](https://download.geonames.org/export/dump/admin1CodesASCII.txt), [cities5000.zip](https://download.geonames.org/export/dump/cities5000.zip). [GeoNames readme](https://download.geonames.org/export/dump/readme.txt) CC-BY 4.0 lisansını, cities5000 nüfus/PPLA sınırını ve admin1 adlarının İngilizce olabildiğini açıklar. [Lisans](https://creativecommons.org/licenses/by/4.0/). Meta.json içinde GeoNames bağlantısı, atıf, yapılan dönüşümler, kaynak SHA-256 ve garanti verilmediği notu vardır.

- cities5000: nüfusu 5000 üstündeki yerleşimler veya PPLA; bütün köy/mahalleleri kapsamaz. Küçük Diyanet yerlerinin bir kısmının çapa olamaması buna ve ad farklarına bağlı olabilir; neden teyit edilmeden kesinleştirilmedi.
- CY tüm ada GeoNames kapsamıdır. Diyanet countryId=1 KKTC etiketi korunmuştur; güney yerleşimlerinin KKTC'ye ait olduğu iddia edilmez. Üretim/mobil entegrasyonundan önce ayrı sınır/kapsam kararı gerekir.
- 954 Diyanet kaydı eşleşmedi; meta.eslesmeyenDiyanet kimlik/ad/ülke/sebep bilgilerini içerir. Adlar zorla düzeltilmedi.
- Aynı GeoNames noktasına gelen 18 ek Diyanet çapası saklanır; 3210 çapa kimliği ile 3192 doğrudan yerleşimin farkı budur.
- En yüksek yakın-konum mesafesi 249.729 km. Aynı tz/DST koşulu namaz vakitlerinin mekânsal eşitliğini kanıtlamaz. Yeni katalog kamuya/uygulamaya bağlanmadı.
- Saat dilimi imzası mevcut yardımcıdaki dört mevsim örneğinden alınır; yıl 2026. IANA kimliği ayrıca birebir eşit tutulur. Yeni yıl/tzdata için yeniden üretim gerekir.

Kaynak SHA-256: admin1 2e4867f5397acb056ea26377601b57af37cb4c81399770225018e9e439e91ad3; cities5000.txt 2e2669083ab338236ca196fd4e03ed299188d2b7f4048e7c6f05d3a8d443204e. Yerel Diyanet girdi özeti: d0d6d0fae35ec04776572a13a8d2490180e9fda633cb3673749e7d3e0093551a.

## Testler ve LF doğrulaması

- Yeni motor paketi: 13/13. Kompakt ad, Unicode NFC, eşleme önceliği/nüfus, Latin dışı boş anahtar, ülke/IANA/DST/mesafe kapıları, kırık kimlik, deterministik sıralama, CLI ve gerçek 21 ülke dosya tutarlılığı.
- Tüm scripts/*.mjs + scripts/resmi/*.mjs: 36 dosya ayrı ayrı node --check ile temiz. Node --check birden çok dosyayı tek çağrıda denetlemediğinden dosya döngüsü kullanıldı.
- node scripts/eslesme-dogrula.mjs: 869 ilçe geçerli.
- Ayrı managed detached worktree, taban 09530cf; yeni dosyalar test kopyasına taşındı. core.autocrlf=false/core.eol=lf komutları tek başına mevcut checkout dosyalarını yeniden yazmadığından yalnız geçici kopyadaki 72 metin dosyası CRLF→LF çevrildi; CR kalmadığı denetlendi. Ana repo workflow/kota dosyaları değiştirilmedi, test beklentileri gevşetilmedi.
- Tam node --test test/*.test.mjs: **235/235 geçti; hata 0; atlanan 0; iptal 0**. Bazı mevcut testler yalnız kendi geçici yerel bare Git depoları ve 127.0.0.1 sahte HTTP sunucularını kullanır; GitHub'a push/canlı Diyanet erişimi yoktur.
- GeoNames yerel önbelleğiyle ikinci üretim: 44/44 JSON byte eşit. Katalog ağacı SHA-256: cfa8f9bb99f7c5bcee3f8fbd55af30bc03f54072e3b1f8b49601ccc3b45e8d6f.
- Korunan 1074/1074 dosyanın görev başı/sonu ham SHA-256 değerleri eşit. Türkiye veri dosyaları, mevcut yurt dışı katalogları ve scripts/resmi/kota.mjs korunur.
- git diff --check temiz. Geçici worktree temizliği tamamlanamadı: Codex archive_worktree aracı “The task's primary checkout cannot be removed” korumasıyla kaldırmayı reddetti; sonraki bağlama/arşivleme denemesinde attachment eşleşmesi de sağlanamadı. Yol: C:/Users/Dogan/.codex/worktrees/yurtdisi-faz1b-lf-test/ezan-vakti-data. Checkout ve test kopyası korunmuştur; bu durum ana feature dalının kod/test sonucunu değiştirmez. Araç koruması manuel force silmeyle aşılmadı. Ham GeoNames dosyaları yalnız os.tmpdir()/ezan-vakti-geonames altında; repo içinde yoktur.

## Çıktı boyutu ve commit

44 JSON: **6,592,620 bayt = 6592.62 KB = 6.593 MB** (ondalık); 6.287 MiB. İki ülke/meta dosyası + 21 eyalet ve 21 şehir dosyası.

Bu rapor, iki yeni script, bir test, üretilen 44 JSON ve TASKS/CHANGELOG/DECISIONS kayıtları aynı yerel commit'te tutulur. Kesin SHA teslim mesajında ve geçici kanıt dizinindeki commit.json içinde verilir; rapor kendi commit SHA'sını içermediği için döngüsel hash oluşmaz. Push, PR, merge, CI, workflow, mağaza veya canlı Diyanet isteği yapılmadı.

Geri dönüş: yayınlanmamış bu feature dalı korunabilir veya yalnız bu yerel commit ayrı kararla revert edilir. Mevcut ana kataloglara ve Türkiye üretim dosyalarına geri alma işlemi gerekmez; hiçbirine müdahale edilmedi. Bu görev mobil tüketici entegrasyonu veya yakın-konum doğruluğu için yayın onayı değildir.


## Faz 1B.2 — Veri kalitesi iyileştirmesi (4 Aralık 2026)

Taban: 31d9a13. Yalnız GeoNames indirmesi; canlı Diyanet/Awqat isteği, push, PR, merge, CI yok. Ham GeoNames dosyaları (cities500.zip, alternateNamesV2.zip) os.tmpdir()/ezan-vakti-geonames altında; repoda yok.

| Ölçüt | Önce (31d9a13) | Sonra |
|---|---|---|
| Çapalanan Diyanet | 3210 / 4164 | 3691 / 4164 (369'u cities500 ikincil havuzundan) |
| Eşleşmeyen yerleşim (kullanıcı listesi) | 211 | 203 |
| Yakın-konum mesafesi ort. / medyan | 25,23 km / 11,79 km | 24,95 km / 11,41 km |
| Maks. mesafe | 249,729 km | 249,729 km (ABD seyrek bölge; 250 km sınırı korunur) |
| Toplam JSON (44 dosya) | 6.592.664 bayt | 6.781.737 bayt |
| Çapraz tz/DST / kırık kimlik / KKTC güney ihlali | 0 / 0 / – | 0 / 0 / 0 |

1. **cities500 yalnız çapa havuzu.** Kullanıcı listesi cities5000 olarak kalır (KKTC hariç). cities5000'de ad eşleşmesi bulunmayan Diyanet kayıtları ikinci geçişte cities500'de aranır; eyalet doğrulaması olmayan ülke düzeyi eşleşme yalnız tekil adayla kabul edilir (45 belirsiz kayıt reddedildi). Ad hiç eşleşmezse Diyanet adının yalnız "X (Bölge)", "X/EK" ve "ST." gürültüsü temizlenmiş varyantı denenir; aynı ülkede birden çok Diyanet kaydına düşen varyant ve parantez içi şehir adı (ör. UERDING (KREFELD) → Krefeld) bilinçli olarak kullanılmaz. Mevcut 3210 çapanın seçim kuralı değişmedi; KKTC güney kayıtları dışlandığı için 4'ü düştü.
2. **Yerel resmî adlar (alternateNamesV2).** Akışla açılır (diske çıkarılmaz; boyut ve CRC32 doğrulanır), 21 ülkenin admin1 ve gösterilen şehir kimlikleriyle süzülür (77.747 aday ad). Dil: ülkenin resmî dili; CH kantona (TI it, GE/VD/NE/JU/FR/VS fr, diğerleri de), BE bölgeye (VLG nl, WAL fr, BRU fr/nl), CA-QC fr. Seçim: isPreferredName=1 (tarihi/argo/süresi bitmiş hariç) → birincil dilde tekil tercihsiz ad → KKTC'de Diyanet adıyla doğrulanan ad → GeoNames name. Dağılım: tercihli 4280, yerel-dil 611, Diyanet-doğrulanmış 6, GeoNames adı 16196. Örnekler: Munich → München, Bavaria → Bayern, Vienna → Wien, North Rhine-Westphalia → Nordrhein-Westfalen, Köln → Köln, Zürich → Zürich, Geneva → Genève. Bilinen sınır: dil sınırındaki bazı CH yerleşimleri kanton diline göre adlanır (Düdingen → Guin) ve GeoNames'in bazı tercihli adları tartışmalıdır (Val-des-Sources → Asbestos).
3. **KKTC sınır koruması (fail-closed).** CY havuzları çapa ve kullanıcı listesinden önce süzülür: temkinli Yeşil Hat kuzeyi çokgeni + açık güney ad listesi (Limassol, Larnaca, Paphos, Paralimni, Ayia Napa, Protaras, Deryneia, Pyla, Strovolos vb.) + CY.05/CY.06 reddi. Bölünmüş başkent için yalnız GeoNames 146268 (Lefkoşa) açık izinlidir. Diyanet countryId=1 içindeki LARNAKA, PILE, LIMASOL, BAF çapalanmaz (sebep kktc-guney-dislandi). cities5000 İskele/Geçitkale gibi ilçe merkezlerini içermediği için yalnız KKTC listesi kuzey-süzülmüş cities500'dür (14 yerleşim). Eyaletler GeoNames admin1'den Gazimağusa/Girne/Lefkoşa ile sınırlıdır (KKTC'nin 6 ilçesi GeoNames'te yok); CY.03 içindeki Pérgamos/Beyarmudu KKTC idaresine göre CY.01'e bağlanır (admin1Kaynak alanında saklı). Doğrulama kapısı kktcGuneyIhlali > 0 ise üretimi durdurur.

Doğrulama: ikinci çalıştırmada 44/44 JSON bayt-bayt eşit; katalog ağacı SHA-256 eb3bc23ae25d5c1ed4c5248ab9e9ea9849d850ade9e4cab09b06dbe10812ac37. Kaynak SHA-256: cities500.txt 8aa6856479ce89b57c2290dec2d2dadb2757e2f2ab4ddeccfff7846227e4bacc; alternateNamesV2.zip 24c77d890e8221d8e87c6e85713601ef0c0089bb9509768f0b5afc37862b1d97. Faz 1B motor testi 20/20; 36 script node --check temiz; eslesme-dogrula 869 ilçe. Tam LF paketi sonucu teslim mesajındadır. Korunan Türkiye ve mevcut yurt dışı katalog dosyaları ile scripts/resmi/kota.mjs değişmedi.
