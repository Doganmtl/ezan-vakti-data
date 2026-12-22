# Devir teslim — ezan-vakti-data
Son güncelleme: 28.11.2026 · Claude Code

> **Tarihsel devir kaydı (28.11.2026):** Aşağıdaki tablo dönemsel anlık görüntüdür; aktif görev ve uygulayıcı Doğan tarafından görev bazında belirlenir. Hiçbir ajana otomatik üretim, canlı API, secret veya yayın yetkisi verilmez.

| Alan | Değer |
|---|---|
| Aktif geliştirici | **Görev bazında Doğan tarafından belirlenir** *(28.11.2026 tarihsel kayıt: Claude Code)* |
| Aktif görev | D23 tamamlandı: kota modeli ve kalıcı kota aracı develop'ta (PR #19, #21); teşhis run 46126362363 (6 HTTP). Kalıcı defter: `kota-defteri` dalı |
| Dallar | `develop` `f4ae109` · `main` (PR #5 + günlük bot) · belge PR'ı `claude/kapsam-alternatif-hesaplama` (PR #12) · yerel, push edilmemiş `pilot/awqat-gunluk` `5aba547` (DailyContent deneme workflow'u) |
| Son commit | develop `f4ae109`; PR #12 ucu bu belgenin commit'i |
| CI / test | Yerel `node --test test/*.test.mjs` 144/144 (develop); PR #11 dalında 147/147 |
| Tamamlanan | Sözleşme 2, yıllık arşiv, DateRange/Monthly workflow'ları, eski günlük 100 istek defteri (tarihsel D16 — D24 ile `GUNLUK_ISTEK_TAVANI: "yok"` olarak değiştirildi), öncelikli ilk dilim (D17), hutbe arşivi, fonksiyon sözleşmesi 1.1 |
| Yarım | Quota/My `benefit` hizmet toplamına mı parametreye mi uygulanıyor (doğrulanmadı; D23 ikisini birden uygular) · DailyContent yanıt biçimi (istenmedi) · zamanlamayı açan PR (öncelik listesini kaldırma, dilim; kota defteri artık D23'te) |
| Bilinen sorunlar | Pilot dalı Actions önbelleği main defterince görülmez → ortak defter/ofset gerekli · eski v1 mobil okuyucular yıllık dosyayı son içerik değişiminden 14 gün sonra reddeder (mobil v2 politikası herkese açık yayından önce) |
| Sonraki görev | D24 onayı → develop + main; zamanlama PR onayı → DateRange 3/gün (ilk toplama ≈ 3 gün), Monthly 1/gün 30 ilçe (KOTA-ANALIZI §6) |
| Gerekli onaylar | `awqat-test` ve `awqat-uretim` ortam onayları · PR #12 → develop · yeni Data PR'larının main'e alınması · PR #11 taslak kalır (merge yok) |

## Devam ve devir kuralı (yalnız Doğan'ın açık görevlendirmesiyle)
> Data deposunda **canlı Diyanet API, kota okuma, workflow tetikleme, ortam onayı, secret ve yayın işlemleri hiçbir ajana otomatik yetkili değildir** — yalnızca Doğan'ın açık onayıyla yürütülür. Çevrimdışı kod/test/belge çalışmaları Doğan'ın belirlediği dal ve kapsamda yürütülür; `main` üretim tabanı tek geçerli referanstır (eski yerel arşivlerden otomatik geri taşıma yasaktır).

## Değişmeyen kurallar (tüm devirlerde)
Diyanet Awqat Salah API tek resmî vakit kaynağıdır; üçüncü taraf yedek sağlayıcı ve Adhan/alternatif hesaplama kapsam dışıdır. D24 gereği DateRange yer bazında aylık 10, diğer hizmetler hizmet+parametre bazında 10 sınırlıdır ve geçerli sınırlar `Quota/My` üzerinden belirlenir; ortak günlük 100 HTTP politikası yoktur (çalışma grubu bütçeleri: DateRange 110, Monthly 40; günün ayeti, hadisi ve duası 22 Aralık 2026 kararıyla mobil yerel kütüphanelerden sağlanır, `DailyContent` üretim yolu kapalıdır ve `gunluk.yml` yalnız resmî Cuma hutbesini günceller). Canlı Diyanet API, secret, force push, yetkisiz merge, `main`/`develop`'a doğrudan yazma ve mağaza/TestFlight dağıtımı yalnız Doğan onayıyla yapılır. Görsel tasarım kapsam dışı. Kullanıcı verisi ve mevcut fonksiyonlar korunur. Aynı depoda aynı anda tek yazar. Gerçek cihazda yapılmayan test yapılmış sayılmaz.

## Devir prosedürü (yerel çalışma ve yayın izni ayrıdır)
> **Kesin kural:** Açık görev yetkisi olmadan hiçbir ajan kendiliğinden `commit`, `push`, `PR`, `merge`, yayın, CI tetikleme veya kullanıcının mevcut değişikliklerini/stash kayıtlarını silme işlemi yapamaz.
1. Yerel geliştirmeyi test edilebilir/güvenli noktaya getir; yarım kalan işleri ve riskleri açıkça raporla (kullanıcının mevcut yerel değişiklikleri ve stash kayıtları korunur).
2. `commit`, `push`, `PR` veya `merge` yalnızca Doğan'ın o görev için açıkça verdiği dal ve yayın yetkisi varsa uygulanır; yetki yoksa izole yama/rapor teslim edilip durulur.
3. Bu belgedeki tabloyu ve devir notunu yalnızca yetkili görev kapsamında güncelle; yayın yetkisi ayrı alınmadan uzak depoya gönderme.
4. Doğan'a bu belgenin ve test/kanıt çıktılarının bağlantısını ver.

Devralan (salt okunur başlangıç): yerel `git --no-optional-locks status` ve aktif dal/SHA → bu belge → görev talimatı; uzak `git fetch` yalnız görevde açıkça izin verildiyse yapılır. Genel proje analizi tekrarlanmaz.
