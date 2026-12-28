# Değişiklik günlüğü

## 28 Aralık 2026 — Cuma hutbesi denemeleri Perşembe akşamına alındı
- `gunluk.yml`: Perşembe 18:00 – Cuma 09:00 TSİ arası saatte bir deneme. Cuma 05:00 ana kontrolü, 09:00 yeniden denemesi ve Bayram cronları aynen korunur.
- `hutbe-kontrol.mjs`: saatlik denemeler Perşembe günü yarınki Cuma'nın hutbesini arar; geçerli hutbe yayımlandıysa kurulum, test ve dış istek olmadan erken çıkar. Hutbe çekme kodu, JSON şeması ve namaz vakti işleri değişmedi.

## 22 Aralık 2026 — DateRange #84, kota defterinin geriye uyumluluğu
- 4 Aralık toplu katalog kullanımını etkin aylık ve yıllık sayaçlardan ayır. Kayıtları diskte koru ve eşzamanlı yazımda tek say. Yeni sorguların parametre denetimi, rezervasyonlar, D24 ve D14 değişmedi.

> **Tarihsel Kapsam Notu (D32 — 15 Aralık 2026, Doğan):** Ezan Vakti namaz vakti veri operasyonu yalnızca Türkiye kapsamındadır (81 il, 973 idari ilçe, 868 bağlı benzersiz vakit kimliği, 869 fiziksel vakit dosyası). Aşağıdaki 4–13 Aralık 2026 tarihli yurt dışı kayıtları tarihsel izlenebilirlik için korunmaktadır; aktif sistem bakımından yürürlükten kalkmıştır.

## 22 Aralık 2026 — Roadmap Madde 01: Yurt dışı teknik kalıntılarının temizlenmesi (yerel yayın adayı)
- Kaldırılan tarihsel teknik belgeler: `docs/yurtdisi-faz1b-RAPOR.md` ve `docs/YURTDISI-SOZLESME.md`.
- `config/awqat-sozlesme.json`: kullanılmayan yurt dışı toplu uçları (`uclar.tumEyaletler`, `uclar.tumSehirler`) kaldırıldı; Türkiye eşleme uçları ve 13 hizmetli `Quota/My` kota eşlemeleri korundu.
- `scripts/publish-data.sh`, `test/monthly-bugun.test.mjs` ve kök teknik belgelerdeki (`AUTOMATIONS.md`, `DECISIONS.md`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `ROADMAP.md`, `URETIM-HAZIRLIK.md`) yürürlükten kalkmış yurt dışı operasyon tarifleri temizlendi; kalıcı regresyon koruması (`test/yurtdisi-temizlik.test.mjs`) eklendi.

## 15–22 Aralık 2026 — D32 yalnız Türkiye, D24 kesin kota, yerel günlük içerik ve Cuma/Bayram hutbesi (PR #134 / PR #135)
- Yurt dışı namaz vakti operasyonu, iş akışları ve `docs/v1/yurtdisi/` alt ağacı kalıcı olarak kaldırıldı (D32).
- D24 kesin kota motoru ve ROACH-01–09 düzeltmeleri, yerel günlük içerik kararı (DailyContent üretim yolu kapalı) ve Cuma 05:00/09:00 + 2027 Bayram hutbesi takvimi üretime alındı (`main @ 653648d4`).

## 18 Aralık 2026 — günlük içerik tırnak regresyonu (taslak)
- Tek adımda dengelenemeyen ardışık dış tırnaklar, iç metne dokunmadan temizlenir. İç alıntı için yalnız tek ve benzersiz dengeli aday; belirsiz iç hata reddedilir. Yeni yayın mekanizması yok, doğrulama ve kaynak kuralları korunur.
- 6 regresyon vektörü; gerçek üretici biçimleme ve yayın kontrolü kapsamında mevcut testler güçlendirildi. Yerelde 36/36 tırnak + 1/1 yayın testi; tam paket, canlı istek ve mobil değişiklik yok.


## 14 Aralık 2026 — DateRange offline hata düzeltmesi (taslak)
- Run 49175114470: mobil uyum testi sabit TRT/UTC gece yarısı senaryolarıyla deterministik; üretim doğrulayıcısı değişmez.
- Defter kaydı yalnız gerçek worktree ve mevcut zorunlu dosyalarla yapılır; yalnız olay adımının açtığı dizin atlanır, gerçek eksik defter fail-closed. Yerel git fixture regresyon testi eklendi.

## 13 Aralık 2026 (gece) — D29/D30 uyum, geçersiz kılma sinyali
- Yurt dışı: kendi saat dönüşümü kaldırıldı; saatler Awqat'tan geldiği gibi; dosyanın her günü sitede birebir eşit olmalı, sitede olmayan gün yayınlanmaz (SITE_KAPSAM, API isteği yok). `o` günün gerçek ofseti; tahmini ofset (`tahminiOfset`) yalnız kapı. Ham imza (`hamImza`) yetkisiz saat değişikliğini durdurur.
- Site erişim (SITE), kapsam eksikliği (SITE_KAPSAM) ve gerçek uyuşmazlık (SAGLAMA) ayrı sınıf; erişim kesicisi. Türkiye'de site yalnız Monthly–DateRange uyuşmazlığında hakem (tembel okuma; D28 korunur). Site saatleri diske yazılmaz.
- Yeni: `scripts/resmi/gecersiz-sinyali.mjs`, `gecersiz-uret.mjs` (kuru çalışma), `yayin-denetim.mjs`; ortak vektörler `test/vektorler/gecersiz-sinyali.json`. `docs/v1/gecersiz.json` henüz YAYINLANMADI.

## 13 Aralık 2026 (akşam) — O6 erken yeniden değerlendirme, tek yayın koruması
- `adaylariSec`: Yol A şalteri açıkken "yol-a-acik" sınıfı (GECE_YARISI_SOZLESMESI) karantinaları, girdisiz ya da şalter-kapalı parmak iziyle düşmüş olanlar dahil, vadesini beklemeden aday olur. Başka sınıf, geri çekilme süresi, D16/D24 istek sınırları ve doğrulama kapıları değişmez. Yol A durumu yalnız bu sınıfın parmak izine girer (diğer sınıflar için sabit; eski kayıtlarla uyumlu).
- `publish-data.sh`: GitHub koruması artık `scripts/resmi/yayin-koruma.mjs eylem` çağırır; Bash/JS çift kopyası kalktı (kapsam tablosu paritesi test altında).
- Kullanılmayan paralel referans model `yayin-uyumluluk.mjs` (ve testi) kaldırıldı: hiçbir üretim kodu içe aktarmıyordu; üretim yolu `capa-gecis.mjs` + `yayin-dogrula.mjs`.

## 13 Aralık 2026 — Operasyon olay yönetimi ve ortak yayın altyapısı
Kalıcı olay defteri, yayın manifesti ve güvenli kurtarma, ortak yayın kapsam tablosu (vakitler-anlam/vakitler-ya adresleri), Yol A dosyası eski adrese yazılamaz kuralı, O5 kontrollü örnekleme. Kota/D24/D26/D28 ve doğrulama eşikleri değişmedi; Yol A şalteri kapalı. Ayrıntı: AUTOMATIONS.md.

## 2026-12-12 (akşam) — D28 genişletildi: bütün Monthly–DateRange uyuşmazlıkları
- Uyuşmazlığın büyüklüğü, vakit/tarih sayısı ve ilçe sayısı ne olursa olsun yayındaki geçerli dosya korunur; Monthly üzerine yazmaz, ek DateRange yok, diğer ilçeler engellenmez, koşu durmaz. D12 durdurması ve D25 kurtarması bu uyuşmazlıklar için artık tetiklenmez (kod yerinde; `TUTMA_UYUSMAZLIK` satırı kaldırılırsa geri gelir). Bozuk/geçersiz veri güvenlik kapıları aynen duruyor.
- `dakika-tutma.mjs`: koşul "tek vakit ≤1 dk" kaldırıldı, kayda fark sayısı ve en büyük fark eklendi; env `TUTMA_1DK` → `TUTMA_UYUSMAZLIK`.

## 2026-12-12 — D28: Monthly 1 dk fark yayındaki veriyle devam; yayın çakışması; kalıcı kota
- `scripts/resmi/dakika-tutma.mjs` (yeni) + `guncelle.mjs`: tek vakitte ≤1 dk farklı ilçelerde yayındaki dosya korunur, koşu durmaz, ek istek yok; kayıt `monthly-tutulan.json` (kota-defteri dalı), özet Actions'ta. >1 dk/çok vakit/tarih farkı D12 altında aynen durdurur.
- `publish-data.sh`: main kapsam dışında ilerlediyse ff-only ileri sarıp yayınlar; kapsam dosyası değiştiyse reddeder (12.12 run 48995531820'deki 95 kaybın nedeni).
- Kota: artırılmış dönem anahtarları ve kod yolu kaldırıldı; `kotaPolitikasiDogrula` yasaklı anahtarı reddeder (K00 çevrimdışı çalışmasından).

## 2026-12-11 — Monthly uyuşmazlığı için otomatik iyileştirme (D25)
- Monthly doğrulaması ≤2 ilçede, ilçe başına tek vakitte ve ≤1 dakika fark bulup D12 ile duruyorsa, aynı çalışma içinde kontrollü kurtarma yapılır: yalnız o ilçelere 365 günlük DateRange → bellekte aday dosya → Monthly yeniden doğrulama → D12 eşiği yeniden uygulanarak normal atomik yayın (bağımsız yayın doğrulayıcısı değişmedi). Başarısızlıkta canlı veri aynen kalır.
- Yeni `scripts/resmi/uyusmazlik.mjs` (kayıt, uygunluk, kalıcı olay defteri, durum makinesi, orkestrasyon), `uyusmazlik-kapat.mjs` (yayın sonrası PUBLISHED/RECOVERY_FAILED), `operasyon-raporu.mjs` uyuşmazlık özeti. Olay defteri `kota-defteri` dalında `uyusmazlik.json`.
- `guncelle.mjs`: DateRange üretimi `dateRangeYenile` olarak ayrıldı (davranış aynı); kurtarma için ayrı rezervasyon kimliği (`<run>:kurtarma`) ana rezervasyonu ezmez; `kotaDefterineEkle` birden fazla çalışma kimliği kabul eder.
- `guncelle-aylik.yml`: yalnız env ve iki yayın sonrası adım eklendi; zamanlama, concurrency, HTTP tavanı (40) ve yayın adımı aynı.
- İnceleme düzeltmeleri: (1) olay defterinin sonradan kaybı fail-closed (kurulum kaydı kota defterinde `uyusmazlikKurulum`; kayıt varken dosya yoksa istek yok, boş defter yazılmaz; kayıt yoksa ilk kurulum); (2) `uyusmazlik-kapat.mjs || true` kaldırıldı, kapanış hatası adımı kırmızı yapar, özete `kapanisHatasi` yazar ve Actions raporunda "Olay defteri kapanışı BAŞARISIZ" görünür; (3) PUBLISHED olaylar budanınca anahtar özetleri `kalici` listede kalır, çözülmüş uyuşmazlık yeniden API tüketmez.
- Birleştirme öncesi ek denetim: (4) PENDING_QUOTA olaylarının ilçeleri sonraki normal Monthly çalışmasında dilime öncelikli alınır (dilim "hedefli" işaretlenir); karşılaştırmada uyuşmazlık tarihi geçmişte kaldıysa ya da Monthly kapsamı dışındaysa olay MANUAL_REVIEW_REQUIRED olur, eşitlendiyse ya da başka olaya devredildiyse yeni SUPERSEDED durumuna geçer (sessizce unutulmaz). (5) Güvenli yayın politikası: D12 aşılmasa bile >1 dk fark ya da bir ilçede birden fazla vakit/tarih farkı otomatik yayınlanmaz (Monthly değerleriyle sessiz düzeltme kaldırıldı; insan incelemesi). Tek ilçe, tek vakit, 1 dk durumu eskisi gibi sürer. (6) offline-tests.yml main hedefli PR'ları da kapsar. Toplam test 351.
- 19 yeni çevrimdışı test (toplam 346); canlı Diyanet isteği yok.
- Canlı işlem: 9340 (İznik) ve 9342 (Keles) için hedefli DateRange (run 48875638096) + Monthly doğrulaması (run 48876448391) mevcut üretim akışlarıyla yapıldı; "tümü eşit".

## 2026-12-06 — BR/CN ulke-nufus çapa denetimi
- 332 çapa (BR 139, CN 193) çevrimdışı tarandı: parantezli eyalet ipucu ↔ GeoNames admin1, Diyanet adı ↔ çapa adı/alternatif adlar, daha büyük adaş, Diyanet kimlik komşuları ve PPLX/nüfussuz çapa kontrolleri.
- Bariz yanlış 1: 12546 QUXIAN ( SICHUAN ) Quzhou (Zhejiang) yerine Qujiang (Qu ilçesi, Sichuan) çapasına alındı (≈48 dk boylam farkı). Diğer ipuçlu kayıtların tamamı eyaletle tutarlı.
- Belirsiz, değiştirilmedi (yanlışsa TABAN kapısı karantinaya alır): 12430 BAOSHAN (Şanghay ilçesi / Yunnan), 12405 YUANJIANG (Yunnan / Hunan), 12537 QINGLONG (Chongqing / Hebei / Guizhou).
- Katalog: çapalı 7.064, sözlük 166, eşleşmeyen 2.557; tüm kapılar 0. vakit-meta değişmedi.

## 2026-12-06 — Yurt dışı vakit Run #5 çıkış 2 ve TABAN çapa düzeltmesi (yerel commit)
- Run 47565015924 (#5): 100 seçilen, 96 yazılan, 4 TABAN reddi; yayın adımı çalıştı (58d53b4 Data snapshot: yurtdisi-vakit), veri ve karantina kaybı yok. Kırmızı sonuç yalnız çıkış 2'den.
- yurtdisi-vakitler.yml: çekim adımı çıkış 2'yi (kısmi başarı) uyarıyla başarılı sayar; çıkış 1 adımı yine başarısız kılar. Yayın koşulu değişmedi.
- Kök neden bizim çapa eşlememiz (Diyanet verisi değil): 12125 VICOSA → Viçosa AL (30 dk), 12511 LINJIANG → Linjiang JL (75 dk), 12514 LISHI ( SHANXI ) → Lishi SX (15 dk) sözlükle düzeltildi; 12178 VENDA NOVA (Belo Horizonte semti, GeoNames'te yok, −15 dk) gerekçeli reddet.
- Aynı nedenli 7 açık yanlış çapa da sözlükle düzeltildi: SAO PAULO (S.P.), PORTO ALEGRE (R.G.S.), RIO CLARO (S.P.), CRUZEIRO DO SUL (ACRE), MONTENEGRO (R.G.S.), PILAR (A), LAIWU. origin/main 43ca845 birleştirildi: Run 47574562246 redlerinden 12128 CRUZEIRO DO SUL (ACRE) zaten düzeltilmişti, 14222 SALAMANCA (Madrid semtine bağlıydı) Salamanca (Castilla y León) çapasına alındı.
- Katalog: çapalı Diyanet 7.065 → 7.064, doğrudan 6.389, yakın konum 54.605, eşleşmeyen 2.556 (yanlış çapaya bağlı Rondônia/Piauí/Goiás şehirleri artık başka şehrin vaktini almıyor); tüm kapılar 0.
- Yeni `scripts/yurtdisi-vakit-meta-yenile.mjs` (0 HTTP): katalog değişince vakit-meta sayımlarını yeniler; 6 karantina kaydı (12125, 12128, 12178, 12511, 12514, 14222) düşürüldü (toplamHedef 7.064, taze 294, bekleyen 6.770).

## 2026-12-05 — 207 ülke resmî yurt dışı kataloğu (yerel commit)
- Resmî katalog (docs/v1/yurtdisi/resmi) 21 ülkeden 207 ülkeye çıktı: 3.570 eyalet, 63.550 şehir; çapalı Diyanet 7.065 / 7.739 (önce 3.828 / 4.164). Faz 1 dosyaları ve mevcut 3.828 çapa değişmedi.
- Siyasi sınır kayıtları (Kırım, Ukrayna, Tayvan, Filistin, İsrail, Kudüs) kullanıcı onaylı; `onayGerekli` kaldırıldı. Kudüs ülke kaydında iso2 yoktur (null).
- Komşu kapısı artık fail-closed düşürür: kendi Diyanet kaydı çapasız büyük şehir komşu vaktini almaz (112 şehir eşleşmesiz). Çapraz tz, kırık kimlik, KKTC güney, bozuk ad ve komşu ihlali 0.
- vakit-meta.json toplamHedef 7.065, bekleyen 6.965; yetim vakit dosyası 0. Canlı API, push, PR, merge yok.

## 2026-12-05 — Yasal metinler origin/main hâline geri alındı (yerel commit)
- docs/gizlilik.html, gizlilik-v1.html, gizlilik-v2.html ve kullanim-kosullari.html origin/main hâline döndü: mağazada eski sürüm kullananlar varken canlı yasal metin erken değişmez. Sürüm artırımlı yasal güncelleme v0.9.9 yayınıyla yapılacak; bu dört dosyadaki eski üçüncü taraf sağlayıcı anlatımı o zamana kadar bilinçli olarak korunur.

## 2026-12-05 — Yurt dışı eyalet dışı adaş çapa düzeltmesi (yerel commit)
- 8671 SPRINGFIELD (CO), 8693 VERNON (CT), 8798 CAMDEN (ME) yanlış eyaletteki adaşa (Springfield MO, Verona NJ, Camden NJ) çapalanmıştı; boylam farkı 37/7/24 dk güneş öğlesi kayması ve TABAN reddi demekti. Doğru çapalar: Springfield CO (cities500), Rockville CT (sözlük; Vernon kasabasının merkezi), Camden ME (cities500).
- Motor: Diyanet eyaleti GeoNames admin1'e çözülüyorsa (US, CA, DE) başka eyaletteki adaşa ülke-nüfus çapası verilmez; ad tutmayan DE 16, CA 3 ve US HAVAI ADALARI eyaleti stateId → admin1 sabit tablosuyla çözülür. Komşu kapısı eyaleti bilinen kayıtta yalnız aynı eyalete bakar.
- 21 ülke yeniden üretildi: çapa 3.839 → 3.828 / 4.164 (26 çapa doğru eyalete taşındı, 2 yeni çapa, doğrulanamayan 13 kayıt çapasız; sözlük 154 çapa / 30 red); tüm kapılar 0. vakit-meta: toplamHedef 3.828, 3 TABAN karantinası kaldırıldı (kök neden giderildi). Mevcut 100 vakit dosyasının çapası değişmedi.
- Canlı API, push, PR, merge yok.

## 2026-12-05 — Yurt dışı tüm dünya temizliği ve eski üçüncü taraf sağlayıcı kaldırma (yerel commit)
- Üçüncü taraf ayna (eski üçüncü taraf sağlayıcı) bağlantıları, yedek kaynak metinleri ve varsayılan URL'ler scripts/test/docs/workflow'dan kaldırıldı; varsayılan kaynak resmî API, SOURCE_URL yalnız loopback test sunucusu.
- 207 ülke: ulkeler-tumu.json, --yalniz-ulkeler bayrağı, kapsam=tumu düzeltmesi, toplu uçlar varsayılan kapalı; ISO 3166-1/CLDR/yerel ad eşleme tablosu (config/yurtdisi-ulke-esleme.json).
- Eşleme motoru: çöp/semt filtresi, GeoNames kimliğine sabit ad sözlüğü (config/yurtdisi-ad-sozlugu.json), sıkı DL ≤ 2 toleransı, Arapça/Arnavutça/Azerbaycanca/Almanca yerel ad düzeltmeleri, KKTC 6 resmî ilçe.
- Yeni yayın kapıları: bozuk ad, komşu ihlali, BG/MK alfabe; 21 ülke yeniden üretildi (çapa 3.691 → 3.839/4.164, sözlük 146, tüm kapılar 0). Vakit hedefi 3.839'a çıktı; vakit-meta.json toplamHedef/bekleyen yeni katalogla yeniden hesaplandı (100 mevcut dosyanın hiçbiri yetim değil).
- Canlı API, push, PR, merge, CI yok.

## 2026-12-04 — Yurt dışı D24 kademeli cron ve karantina
- yurtdisi-vakitler.yml günde 4 zamanlanmış canlı çalışma (01:47, 12:07, 14:53, 20:29 UTC; 100 yer, ≤110 HTTP), elle varsayılan kuru, timeout 30 dk.
- vakit-meta.json eklemeli karantina/geri çekilme (30/90/180 gün doğrulama, 7 gün HTTP); kalıcı red artık her çalışmada istenmez ve dilimi doldurmaz.
- Bakım modu: tümü taze ya da karantinadaysa 0 giriş / 0 Quota / 0 DateRange. yayin-dogrula sayaçları dosyalardan yeniden hesaplar.

## 2026-12-04 — Yurt dışı Faz 1C.2 ofset/DST düzeltmesi (yerel commit)
- `o` artık Diyanet ISO alanından alınmıyor: günün taban ofseti güneş öğlesinden çıkarılıyor, vakitler IANA tz ofsetine kaydırılıyor, `o` = IANA ofseti; kaynak.ofset düzeltme izi.
- Fail-closed kapılar (sapma, tz uyumsuz taban, gece yarısı, eski tzdata) ve yayin-dogrula'da gün bazlı `o === IANA` kontrolü.
- Hedefler 4.164 → 3.691 (lat/lon/tz çapalı); hatalı 3 pilot dosyası silindi, vakit-meta sıfırlandı.
- Canlı API, push, PR, merge, CI yok.

## 2026-12-04 — Yurt dışı Faz 1C yıllık ofsetli vakit hattı (yerel commit)
- Yeni motor ve CLI: 4.164 yurt dışı hedef için 365 günlük, gün başına dakika ofsetli (o) sözleşme 2 dosyaları; kaldığı yerden devam, 0 adayda istek yok, kotada güvenli duruş, bozuk ofset/vakit sırasında fail-closed red.
- Yalnız elle tetiklenen yurtdisi-vakitler.yml (kuru çalışma varsayılan); yayın yalnız docs/v1/yurtdisi/vakitler ve vakit-meta.json, yayin-dogrula ile.
- Canlı API, push, PR, merge, CI yok.

## 2026-12-04 — Yurt dışı Faz 1B.2 veri kalitesi (yerel commit)
- cities500 ikincil çapa havuzu ve temkinli Diyanet ad varyantları: çapalanan Diyanet 3210 → 3691 / 4164; eşleşmeyen yerleşim 211 → 203.
- alternateNamesV2 akışla süzülür; adYerel bölgenin resmî dilinde tercihli ad (NFC).
- KKTC (countryId=1) güney yerleşimleri fail-closed dışlanır; doğrulama kapısına kktcGuneyIhlali eklendi.
- Yeni birim testleri; 44 JSON deterministik. Canlı API, push, PR, merge, CI yok.

## 2026-11-29 — D24 kurallar ve meta düzeltmesi (taslak PR)
- AGENTS/CLAUDE kalıcı kota, token, kota okuma, pilot yasağı ve mobil CI bütçe kurallarıyla eşitlendi.
- Operasyon raporu günlük ortak tavan olmadığında JSON ve Markdown'da tavan/kalanı `yok` gösterir; HTTP sayımı sürer.
- Monthly doğrulaması DateRange güncelleme sayaçlarını korur, kendi sonucunu `monthlyDogrulama` altında saklar; yayın doğrulaması ve operasyon raporu ayrı çalışma sayaçlarını kullanır. Yeni birim ve çevrimdışı uçtan uca regresyon testleri eklendi.
- Mevcut çevrimdışı testlerde Windows dosya yolu ve ani süreç sonlandırma raporlaması uyumlandı; rezervasyon/güvenli durma kontrolleri korunur.
- Canlı API, secret okuma, workflow tetikleme, mobil CI ve merge yapılmadı; yayın JSON'ları değiştirilmedi.

## 2026-11-28 — D24 kalıcı kota politikası (PR onayı bekliyor)
- Planlama normal 10 hakla (artırılmış dönem planlamada yok); `hizmetToplamSiniri: false`; dönemsel parametre kotaları tedbir kapalıyken de uygulanıyor; parametre aşımı yalnız o parametreyi durduruyor, açıklanamayan aşım hizmeti durduruyor.
- Ortak günlük HTTP tavanı isteğe bağlı (`GUNLUK_ISTEK_TAVANI: yok`); grup tavanı DateRange 100/110, Monthly 30/40. Yenilenecek DateRange yoksa çalışma istek göndermeden biter.
- Testler 184/184.

## 2026-11-28 — kota durumu anlık görüntüsü
- Üretim çalışmaları ve "Kota durumu" aracı son Quota/My okumasını (ek istek olmadan) `kota-defteri` dalına `kota-durum.md` ve `kota-durum.json` olarak yazar. Testler 178/178.

## 2026-11-28 — Diyanet kota modeli düzeltmesi (D23, PR #19 onayı bekliyor)
- Kök neden ve envanter: `KOTA-ANALIZI.md`. 28.11'de üç çalışma "kota yenilenmiş görünmüyor (en az kalan null)" ile durdu: boş Quota/My "bilinmiyor" sayılıyor, kota tek havuz ve operasyonel 100 ile karışık modelleniyordu.
- Yeni: `scripts/resmi/kota-defteri.mjs` (gün/ay/yıl × hizmet, hizmet|parametre), `kota.mjs` (`hizmetDurumu`, `parametreIzni`, `kuralSiniri`, `hizmetParametre`, `kotaLogOzeti`); `ucPlani` ve "en az kalan ≥ 90" kaldırıldı. `defter.mjs` yalnız operasyonel HTTP defteri. Hizmet dolarsa kalan ilçeler planlı bekleyen, parametre dolarsa yalnız o ilçe atlanır. İki üretim iş akışına kota defteri cache adımları. Sözleşme kota bloğu resmî metne göre (10/100, 25.11.2026, emniyet 1 gün).
- Testler: 161/161 (Q1–Q11 senaryoları ve uçtan uca kota testleri).



## 2026-11-28 — feature/privacy-compliance-v2
- Gizlilik politikası v2.0.0 (`docs/gizlilik.html`): kısa özet, içindekiler, 30 madde; Android ve iOS'un kaynak koda dayalı gerçek davranışı (konum/Geocoder/CLGeocoder, GitHub Pages ve eski üçüncü taraf sağlayıcı istekleri, cihazda saklama, yedekleme, widget ve Live Activities, uygulama içi silme, üçüncü taraf listesi, KVKK m.11 ve GDPR hakları). v1 arşivi `docs/gizlilik-v1.html`. Çevrimdışı sayfa testi (4).
## 2026-11-27 (kapsam değişikliği)
- Alternatif namaz vakti hesaplama yöntemleri kapsam dışı (kullanıcı kararı; D19). Fonksiyon sözleşmesi 1.1 §8, görev panosu, TASKS, ROADMAP güncellendi. Kod değişikliği yok (özelliğe başlanmamıştı); Data PR #11 taslak kalır.
## 2026-11-27 (9. tur)
- main'e alındı: PR #2 + PR #4 (PR #5, 0115c53). Yayında tek veri değişikliği: 9183 ŞUHUT.
- Plan A üretimi: `guncelle.yml` (DateRange) ve `guncelle-aylik.yml` (Monthly), `awqat-uretim`, günlük 100 istek defteri, ilk kontrollü dilim; ayna zamanlaması kaldırıldı (geri dönüş: bu PR'ın revert'ü).

## 2026-11-27 (8. tur)
- PR #2: main senkronizasyonu (01067a1); Environment izolasyon testleri; tam resmi eşleme 81/869 ve ŞUHUT (canlı: 4 istek, run 46004878195); resmi adlar Türkçe büyük harf ve ayna çalışmalarında korunur.
- PR #4 (stacked, draft): sözleşme 2 (geriye uyumlu), DateRange yıllık dosya ve arşiv kaydı, Monthly doğrulama ve değişiklik yönetimi, oransal kota payı, uç başına ayrı yayın çalışması, doğrulayıcıda sözleşme 2 kuralları. Üretim etkisi yok.

## 2026-11-27 (6. tur)
- Güvenlik: PR #3 main'e alındı (eski canlı API adımı kaldırıldı).
- Environment izolasyonu; D06 A'+C; tam eşleme ve DateRange canlı testleri; resmi ad uyarlama araçları.

## 2026-11-27 (2) — feature/diyanet-api-preparation
- Resmi kaynak modu, ayrıntılı kısmi yayın sınıfları, güvenli varsayılanlar, pilot betiği ve planı. Üretim etkisi yok.

## 2026-11-27 — feature/diyanet-api-preparation (Claude Code, draft PR #2)
- İlçe bazlı kısmi yayın ve `meta.durum` sınıflandırması; eski veriye yeni damga yok.
- Kalıcı ilçe kimlikleri, eşleme tablosu ve onaylı geçiş listesi.
- Workflow'lar: önce offline test, yayın yalnız publish-data.sh; eski canlı Awqat adımı kaldırıldı.
- Resmi API sözleşmesi, adaptör ve gölge çalıştırıcı (canlı çağrı yok). SOZLESME.md eklendi.
- Üretim etkisi yok: workflow'lar main'den çalışır, merge ayrı onay.

## 2026-11-26 — geliştirme altyapısı
- Yerel yedek ve Google Drive ZIP kullanıcı tarafından tamamlandı; git fsck ve main SHA eşleşmesi kontrol edildi.
- develop başlangıç commit'i: 81a93d787786de5e365d3a4abb6b2a9bfbb75ea7.
- main koruması aktif olarak doğrulandı; ayrıntılı admin ayarları API 403 nedeniyle bağımsız okunamadı.
- GitHub entegrasyonu Android geçici dalında branch/file/commit/PR işlemleriyle doğrulandı; PR #3 kapatıldı, test dosyası silindi, dal temizliği açık.
- Bu dokümantasyon yalnızca develop için; uygulama kodu ve yayın sürümü değişmez.

Önceki sürüm: v1 JSON sözleşmesi. Tarihsel değişiklikler için mevcut README ve Git geçmişine bak; bu belge eksiksiz geçmiş iddiasında bulunmaz.


## 4 Aralık 2026 — Yurt dışı Faz 1B

- GeoNames CC-BY 4.0 admin1/cities5000 tabanlı NFC katalog ve mevcut 4164 Diyanet kimliğini coğrafi çapaya bağlayan çevrimdışı motor eklendi. Yeni çıktılar yalnız docs/v1/yurtdisi/resmi altında; mevcut üretim verisi değişmedi.
- 21 ülke, 402 bölge, 20715 yerleşim; strict IANA/DST/ülke/250 km kapısı, kaynak atfı/hash ve eşleşmeyen kayıtlar.
- Yeni 13 test; tam LF paket 235/235; yerel üretim/koruma doğrulaması. Resmî sicil tamlığı veya yakın-konum vakit doğruluğu iddiası yok; mobil bağlantı/yayın yok.


## 2026-12-11 — Taslak: Cuma hutbesi resmî kaynak geçişi
- Hutbe okuyucusunda yalnız Diyanet resmî duyuru ve dosya bağlantıları; haricî URL reddi, çevrimdışı fixture testleri. Arşiv biçimi ve diğer dinî içerikler korunur. Cuma 05:00 workflow ve zamanlama testi güncellendi. Üretim geçişi ve çevrimdışı testlerin yürütülmesi bekliyor.

- D31: gecersiz.json üreticisi Türkiye için de çalışır (`--alan turkiye`); eşikler DECISIONS.md D31 eki (1 dk tek başına neden değil; >1 dk için >=7 gün ve >=%10; >=60 dk tek günde yeter; toplu onay gerekir). API isteği yok.
