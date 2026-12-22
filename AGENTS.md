# Ajan çalışma kuralları — data

## Ortak çalışma alanında oturum başlangıcı

Bu depo `ezan-vakti-workspace` altındaysa her yeni teknik oturumda, izin verilen yerel okumalarla önce `../AGENTS.md` ve `../STATUS.md`, ardından `../CHAT.md` ve `../HANDOVER.md` dosyalarını aç. Görev, sorumlu, beklenen kanıt ve ilk adımı güncel `../CHAT.md` kaydından doğrula. Başkasının sürdürdüğü işi tekrarlama. Görev kaydı yazma, dış erişim veya yayın yetkisi vermez.

Bağımsız klonda veya üst dizine erişemiyorsan başka klasörlerde arama. Eksik koordinasyon kaydını belirt, görev çakışması yaratacak işe başlama. Araçsız soruda dosya açma. Salt okunur görevde hafıza ve belgeler dahil yazma. Aşağıdaki geliştirme adımlarını yalnız yetkili görev kapsamına uygula. Hukuki içerikler ve testleri kapsam dışıdır.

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

Platforma özel ayrıntılar ARCHITECTURE.md ve TASKS.md içindedir. CLAUDE.md ile çelişki oluşursa dur ve kullanıcıya bildir. Bu belge bir teknik güvenlik mekanizması değildir; GitHub korumaları ve kullanıcı onayı ayrıca geçerlidir.

## ALTIN KURAL — namaz vakti verisi (Dogan, 13 Aralık 2026; ASLA ÇİĞNENMEZ)
Vakit yalnız Diyanet'ten gelir. Bir vakit değeri asla tahmin edilmez, yorumlanmaz, kaydırılmaz ve boş bırakılmaz. En ufak şüphede ilgili konum karantinaya alınır. İnternet kaynakları yalnız KONTROL içindir, sisteme veri bağlanmaz. Yeni kural/öneri önce bu kurala ve komşu konumların gerçek Diyanet verisine karşı denetlenir; kanıtsız hipotez çözüm olarak sunulmaz. Doğrulanamayan Diyanet veri anomalileri (ör. yüksek enlemde tek günlük imsak sapması) karantinada kalır, kural yazılarak "düzeltilmez".

## D30 — Diyanet SİTESİ sağlama kuralı (Doğan, 13 Aralık 2026; D32 ile yalnız Türkiye)
Veri yalnız Diyanet Awqat Salah API'sinden gelir; Diyanet sitesinden ASLA üretim vakti alınmaz, site yalnız SAĞLAMA ve uyuşmazlık hakemliği aracıdır (`scripts/resmi/site-sagiama.mjs`). Awqat'ın saatleri hiçbir koşulda değiştirilmez (manuel müdahale, ofset/yaz saati dönüşümü yok). Türkiye'de (81 il, 973 idari ilçe, 868 mobil benzersiz `vakitIlceId`, 869 fiziksel vakit dosyası) site yalnız Monthly–DateRange uyuşmazlığında hakemdir; site saatleri hiçbir dosya/kayıt/rapora yazılmaz. Yurt dışı operasyonu D32 (15 Aralık 2026) ile kalıcı olarak sonlandırılmıştır.
