# Claude Code çalışma talimatları — data

## Kesin kalıcı kurallar — D24 (Doğan, 21 Aralık 2026)

Bu bölüm eski devir ve karar kayıtlarından önceliklidir.

- **DateRange** Tarih Aralıklı (Yıllık) Namaz Vakitleri endpointi **(Yer Bazında) Aylık 10 İstekle** sınırlıdır.
- Awqat Salah Rest Api Servisi herkesin aynı anda ve sürekli olarak yararlanabilmesi için her bir hizmete (parametre bazında da ayrı ayrı olmak üzere) **10 (on)** sefer erişim ile sınır konulmuştur.
- Kalan kotanızı ve hangi hizmette ne kadar kullanım yaptığınızı `GET /api/Quota/My` endpointi ile anlık olarak görebilirsiniz. Kotalar günlük, aylık ve yıllık olarak ve parametre bazında ayrı ayrı tutulduğu için, geçerli sınırların tamamını bu endpointten öğrenebilirsiniz.
- Uygulama esasları: Sunucu daha düşük sınır bildirirse onu uygula; daha yüksek değer 10 sınırını artırmaz. Tüm hizmetler için günlük 10, ortak günlük 100, ortak ilçe havuzu veya kendiliğinden haftalık kota varsayma. Kalan hak doğrulanamıyorsa ilgili kota tüketen isteğe izin verme; eksik, geçersiz veya çelişkili veriyi yeni hak sayma.
- Kapsam (D32): Yalnız Türkiye — 81 il, 973 idari ilçe, mobilde 868 benzersiz `vakitIlceId`, Data deposunda 869 fiziksel vakit dosyası (`9676` KONYA yalnız Data geriye uyumluluğu). Ortak günlük HTTP tavanı yoktur (`GUNLUK_ISTEK_TAVANI: "yok"`); çalışma grubu bütçeleri (DateRange 110, Monthly 40) ve kalıcı istek defteri korunur. Günün ayeti, hadisi ve duası yalnız mobil yerel kütüphanelerden sağlanır (`DailyContent` üretim yolu kapalıdır; `gunluk.yml` yalnız resmî Cuma ve Bayram hutbesini Awqat kimlik bilgisi ve defteri olmadan günceller).
- `main` ve `develop` dallarına doğrudan yazma/push, force push ve geçmiş yeniden yazma yasaktır; dal ve PR kapsamı Doğan tarafından görev bazında belirlenir.
- Access Token 45 dakika (istemci 25. dk'da yeniler); Refresh Token 7 gün geçerlidir ve rotation ile yenilenir.
- Canlı kota üretim yazılımı tarafından `GET /api/Quota/My?includeUnused=true` ile okunur; ajanlara canlı API, kota okuma, pilot dalı veya workflow oluşturma/tetikleme veya secret okuma yetkisi vermez. Son kota özeti için `kota-defteri/kota-durum.md` okunur.
- Private mobil depolar (`ezan-vakti-android`, `ezan-vakti-ios`) Ocak 2027 dönemine kadar yerelde geliştirilir; mobil CI süre tahmini ve Doğan onayı olmadan tetiklenmez.

- Çalışmaya başlamadan PROJECT.md, ARCHITECTURE.md, TASKS.md, DECISIONS.md ve AUTOMATIONS.md oku.
- Yerel çalışma kökü kullanıcı çalışma alanı (`ezan-vakti-workspace`); Backups ve OneDrive kopyalarına yazma. `git --no-optional-locks status` ve branch kontrolü yap; kirli çalışma ağacını koru.
- `main` ve `develop` üzerinde doğrudan geliştirme/push, force push, `reset --hard` ve gizli anahtar paylaşımı yok. Merge ve yayın yalnız Doğan onayıyla yapılır.
- Önce mevcut davranışı ve ilgili kaynakları incele; kapsam dışı refactor, özellik silme, bağımlılık veya şema kırılması yok. Her görevde kabul kriteri, test, risk ve geri dönüş planı yaz.
- API anahtarı, imza anahtarı, kişisel veri ve gerçek credential hiçbir commit/log/dokümana girmez. Public repo kabulüyle yaz.
- Gerçek cihaz testi yapılmadıysa yapılmış gibi raporlama. CI başarısı mağaza onayı değildir. TestFlight manuel dispatch veya yayın kullanıcı onayı gerektirir.
- TASKS ve CHANGELOG güncelle; açık kararları DECISIONS'a kaydet. Diğer platforma etkileri belirt. Çakışma halinde dur ve sor.
- Aynı depoda/dalda eşzamanlı ve kontrolsüz yazma yapma; aktif uygulayıcı ve kapsam görev bazında Doğan tarafından belirlenir (hiçbir ajana otomatik üretim/canlı API yetkisi verilmez).
- Veri kaynağı yalnız ezan-vakti-data (GitHub Pages) ve Diyanet'tir. Kaldırılmış üçüncü taraf kaynaklar, sağlayıcılar ve ayna adresleri yeniden eklenmez, belgeye geri yazılmaz; yeni dış kaynak yalnız kullanıcı onayıyla eklenir.

Platform: Node.js 24+, GitHub Pages https://doganmtl.github.io/ezan-vakti-data. `scripts/guncelle.mjs`, `scripts/yayin-dogrula.mjs`, `scripts/gunluk.mjs`, `scripts/publish-data.sh`; `test/sahte-kaynak.mjs`; `docs/v1/meta.json`, `iller.json`, `ilceler/`, `vakitler/`, `gunluk.json`, `dini-gunler.json`, `uzaktan.json`. Türkiye vakit kaynağı Diyanet Awqat Salah resmî API'sidir (`VERI_KAYNAGI=resmi` varsayılan); üçüncü taraf ayna kaldırıldı, `SOURCE_URL` yalnız yerel loopback test sunucusunu kabul eder. 81 il, 973 idari ilçe, mobilde 868 benzersiz `vakitIlceId`, Data deposunda 869 fiziksel vakit dosyası (`9676` KONYA dahil). Mobil istemciler yalnızca statik JSON ve yerel önbellek kullanır; üçüncü taraf yedek sağlayıcı yoktur.

Görev başında planı ve etkilenen dosyaları sun; sonunda commit, test çıktısı, kalan riskler ve sonraki adımı raporla.

## ALTIN KURAL — namaz vakti verisi (Dogan, 13 Aralık 2026; ASLA ÇİĞNENMEZ)
Vakit yalnız Diyanet'ten gelir. Bir vakit değeri asla tahmin edilmez, yorumlanmaz, kaydırılmaz ve boş bırakılmaz. En ufak şüphede ilgili konum karantinaya alınır. İnternet kaynakları yalnız KONTROL içindir, sisteme veri bağlanmaz. Yeni kural/öneri önce bu kurala ve komşu konumların gerçek Diyanet verisine karşı denetlenir; kanıtsız hipotez çözüm olarak sunulmaz. Doğrulanamayan Diyanet veri anomalileri (ör. yüksek enlemde tek günlük imsak sapması) karantinada kalır, kural yazılarak "düzeltilmez".

## D30 — Diyanet SİTESİ sağlama kuralı (Doğan, 13 Aralık 2026; D32 ile yalnız Türkiye)
Veri yalnız Diyanet Awqat Salah API'sinden gelir; Diyanet sitesinden ASLA üretim vakti alınmaz, site yalnız SAĞLAMA ve uyuşmazlık hakemliği aracıdır (`scripts/resmi/site-sagiama.mjs`). Awqat'ın saatleri hiçbir koşulda değiştirilmez (manuel müdahale, ofset/yaz saati dönüşümü yok). Türkiye'de (81 il, 973 idari ilçe, 868 mobil benzersiz `vakitIlceId`, 869 fiziksel vakit dosyası) site yalnız Monthly–DateRange uyuşmazlığında hakemdir; site saatleri hiçbir dosya/kayıt/rapora yazılmaz. Yurt dışı operasyonu D32 (15 Aralık 2026) ile kalıcı olarak sonlandırılmıştır.

## Devir — 26 Kasım 2026 (tarihsel kayıt — aktif görev talimatı değildir)
Draft PR #2 feature/diyanet-api-preparation, önce HEAD ve CI doğrula, DIYANET-GECIS.md oku. Main d844d86 ve develop dd5d6d4 denetim anında ayrışmış (1/1); günlük içerik commitini koru, kullanıcı onayı olmadan birleştirme. P0: mirror 403 (run 45792782563), meta 19 Kasım, Mihalgazi 33292. 19 offline test başarılı (45839107799); yayın scripti üretime bağlı değil. Resmi sözleşme ve yeniden yayın izni, mock adaptör, token/rate limit, kimlik haritası, shadow dataset; kaynak tarihleri ve ham satırlar doğrulanmadan üretim yok. Canlı API/secret/merge ayrı onay. ChatGPT yazmayı bitirince tek görev sahibi ol.
