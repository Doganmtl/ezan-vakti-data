# Yol haritası (Data deposu — tarihsel faz kaydı)

> **Güncel Yol Haritası Notu:** Aşağıdaki 1–6 maddelik liste Kasım 2026 dönemi ilk kurulum kaydıdır. Projenin geçerli onaylı **20 maddelik ana yol haritası** ortak çalışma kökü `ROADMAP.md` dosyasındadır (sıra ve kapsam Doğan tarafından belirlenir).

1. Altyapı: yedek, develop, GitHub erişimi, main koruması tamamlandı; alt ayarlar ve restore testi açık.
2. Dokümantasyon: ortak kurallar, mimari, görev listesi.
3. Stabilizasyon: resmi API, veri doğrulama, Live Activity, bildirim/cache, otomatik testler.
4. Fonksiyonlar: günlük içerik/widget, takvim/onboarding, Türkçe UI, favoriler ve paylaşım.
5. Tasarım: logo seçimi, motifler, dinamik arka plan, adaptive tablet/foldable.
6. QA/yayın: cihaz matrisi, erişilebilirlik, performans, lisans, mağaza kontrolü.

Her fazın çıkış kriteri: ilgili kabul testleri, regresyon kontrolü, doküman güncellemesi ve kullanıcı onayı. Sürüm numarası ve yayın tarihi henüz kararlaştırılmadı. Monetizasyon sonraki faz. Alternatif namaz vakti hesaplama yöntemleri bu sürümde kapsam dışı (27.11.2026); Diyanet tek resmî kaynak.

## Resmi kaynak geçişi (27.11.2026, 8. tur sonrası)
1. ✅ Tam resmi eşleme ve resmi adlar (PR #2) · ✅ yıllık mimari offline (PR #4, stacked)
2. Onay: PR #2 → develop → main; PR #4 → develop → main
3. Plan A (önerilen): awqat-uretim ile DateRange yıllık yayın + Monthly doğrulama (kalıcı kota politikasıyla). Plan B: önce Monthly, sonra DateRange. Ayrıntı: URETIM-HAZIRLIK.md "8. tur".
4. Mobil v2 geçerlilik politikası (herkese açık yayından önce) · branch protection (ayrı veri dalı planı) · ~~dönem sonrası kota kararı~~ (D24: kalıcı 10 hak planı, KOTA-ANALIZI §6)

- Gizlilik v2.0.0 yayını: develop → (kullanıcı onayı) main; yayın günü yürürlük tarihi işlenir. Ardından UI/UX ve beta.

## Kapsam kararı — Yalnızca Türkiye (D32 — 15.12.2026, Doğan)
- Ezan Vakti namaz vakti veri operasyonu yalnızca Türkiye kapsamındadır. Yurt dışı operasyonu Doğan'ın kararıyla kalıcı olarak sonlandırılmıştır ve Doğan'ın yeni ve açık kararı olmadan yeniden başlatılamaz. Ezan Vakti yalnızca Türkiye'nin 81 ili ve 973 idari ilçesi (mobilde 868 bağlı benzersiz vakit kimliği, Data deposunda `9676.json` dahil 869 fiziksel namaz vakti dosyası) için hizmet sunar.
