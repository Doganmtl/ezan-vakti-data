# Ajan çalışma kuralları — data

## Kesin kalıcı kurallar — D24 (29 Kasım 2026)

Bu bölüm eski devir ve karar kayıtlarından önceliklidir.

- `main` ve `develop` dallarına doğrudan yazma/push yok. Güncel `develop` tabanlı `codex/` dalı ve `develop` hedefli taslak PR kullan; merge kullanıcı onayı bekler. Force push ve geçmişi yeniden yazma yasaktır.
- DateRange: yer (`cityId`) bazında aylık 10 istek.
- Diğer tüm Awqat hizmetleri: hizmet + parametre (`cityId`) bazında ayrı ayrı 10 istek. Günlük/aylık/yıllık sınırların tek kaynağı `GET /api/Quota/My` yanıtıdır. Sunucu daha yüksek değer bildirse bile sistem kalıcı 10 sınırına göre planlanır; daha düşük bildirilen sınır aşılmaz.
- Ortak ilçe havuzu yoktur; 869 ilçe bağımsız parametredir. Ortak günlük HTTP tavanı yoktur (`GUNLUK_ISTEK_TAVANI: "yok"`); çalışma başına işlem grubu sınırları ve kalıcı istek defteri korunur.
- Access Token 45 dakika; Refresh Token 7 gün geçerlidir ve her kullanımda rotation ile yenilenir.
- Canlı kota yalnız `GET /api/Quota/My?includeUnused=true` ile okunur. `Auth/Login`, token yenileme ve `Quota/My` kotadan düşmez. `includeUnused=false` ile boş liste dönmesi kota bilinmiyor veya bitti demek değildir.
- Tek seferlik pilot dalı/workflow açmak yasaktır. Son kota için `kota-defteri` dalındaki `kota-durum.md` okunur (`kota-defteri/kota-durum.md`); kayıt zamanı belirtilir, canlı kota gibi sunulmaz.
- Bu çevrimdışı kod/test/belge görevinde canlı Diyanet API isteği, workflow tetikleme ve secret okuma yasaktır. PR açılışında da CI çalıştırmamak için commit mesajında `[skip ci]` kullan.
- GitHub `$0.00` Actions bütçesi ve `Usage blocked` aktiftir. `ezan-vakti-android` ve `ezan-vakti-ios` için 1 Aralık 2026'ya kadar mobil CI yok; sonrasında her mobil CI öncesi dakika tahmini ve kullanıcı onayı zorunludur.

- Çalışmaya başlamadan PROJECT.md, ARCHITECTURE.md, TASKS.md, DECISIONS.md ve AUTOMATIONS.md oku.
- Yerel çalışma kökü C:\EzanVakti\Development; Backups ve OneDrive kopyalarına yazma. git status, fetch ve branch kontrolü yap; kirli çalışma ağacını koru.
- main ve develop üzerinde doğrudan geliştirme/push, force push, reset --hard ve gizli anahtar paylaşımı yok. Güncel develop tabanlı dal ve develop hedefli taslak PR kullan; merge kullanıcı onayı gerektirir.
- Önce mevcut davranışı ve ilgili kaynakları incele; kapsam dışı refactor, özellik silme, bağımlılık veya şema kırılması yok. Her görevde kabul kriteri, test, risk ve geri dönüş planı yaz.
- API anahtarı, imza anahtarı, kişisel veri ve gerçek credential hiçbir commit/log/dokümana girmez. Public repo kabulüyle yaz.
- Gerçek cihaz testi yapılmadıysa yapılmış gibi raporlama. CI başarısı mağaza onayı değildir. TestFlight manuel dispatch veya yayın kullanıcı onayı gerektirir.
- TASKS ve CHANGELOG güncelle; açık kararları DECISIONS'a kaydet. Diğer platforma etkileri belirt. Çakışma halinde dur ve sor.
- ChatGPT ve Claude Code aynı dalda eşzamanlı yazmasın; görev sahibi ve son commit kontrolü yap.
- Veri kaynağı yalnız ezan-vakti-data (GitHub Pages) ve Diyanet'tir. Kaldırılmış üçüncü taraf kaynaklar, sağlayıcılar ve ayna adresleri yeniden eklenmez, belgeye geri yazılmaz; yeni dış kaynak yalnız kullanıcı onayıyla eklenir.

Platforma özel ayrıntılar ARCHITECTURE.md ve TASKS.md içindedir. CLAUDE.md ile çelişki oluşursa dur ve kullanıcıya bildir. Bu belge bir teknik güvenlik mekanizması değildir; GitHub korumaları ve kullanıcı onayı ayrıca geçerlidir.

## ALTIN KURAL — namaz vakti verisi (Dogan, 13 Aralık 2026; ASLA ÇİĞNENMEZ)
Vakit yalnız Diyanet'ten gelir. Bir vakit değeri asla tahmin edilmez, yorumlanmaz, kaydırılmaz ve boş bırakılmaz. En ufak şüphede ilgili konum karantinaya alınır. İnternet kaynakları yalnız KONTROL içindir, sisteme veri bağlanmaz. Yeni kural/öneri önce bu kurala ve komşu konumların gerçek Diyanet verisine karşı denetlenir; kanıtsız hipotez çözüm olarak sunulmaz. Doğrulanamayan Diyanet veri anomalileri (ör. yüksek enlemde tek günlük imsak sapması) karantinada kalır, kural yazılarak "düzeltilmez".

## D30 — Diyanet SİTESİ sağlama kuralı (Dogan, 13 Aralık 2026; sabit, tüm veri)
Veri yalnız Diyanet API'sinden gelir; Diyanet sitesinden ASLA veri alınmaz, site yalnız SAĞLAMA aracıdır (scripts/resmi/site-sagiama.mjs). Hangi API değerinin yayınlanacağı sitedeki değerle eşleşmeye göre seçilir (Monthly/DateRange, ofsetli/ham); hiçbiri eşleşmezse dosya yayına girmez. Site değeri hiçbir dosya/kayıt/rapora yazılmaz. Site erişilemezse dosya karantinada bekler (API isteği atılmaz). Kapsam: Türkiye + yurt dışı, tüm yayın yolları.

**13 Aralık 17:46 kesin talimatı:** Awqat'ın saatleri hiçbir koşulda değiştirilmez (kendi ofset/yaz saati dönüşümü yok); ham değer ile dönüşümlü değer "iki aday" değildir. Yurt dışında dosyanın her günü sitede aynı tarihle birebir eşit olmalıdır (tolerans ve başka yıl kıyası yok); sitede olmayan gün doğrulanmış sayılmaz ve yayınlanmaz. Türkiye'de site yalnız Monthly–DateRange uyuşmazlığında hakemdir. Site saatleri hiçbir yere yazılmaz.
