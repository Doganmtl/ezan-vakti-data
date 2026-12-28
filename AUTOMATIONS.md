# Otomasyonlar — data

## Mevcut GitHub Actions
Depoda **5 YAML dosyası** ve GitHub tarafından yönetilen **1 yerleşik Pages akışı** (`dynamic/pages/pages-build-deployment`) olmak üzere toplam **6 aktif akış** bulunur (7 eski tek seferlik workflow `disabled_manually` durumundadır):
- `guncelle.yml` (DateRange): 02:13, 10:13, 20:43 TSİ + manuel; `RESMI_TOPLAM_ISTEK_SINIRI=110`, `GUNLUK_ISTEK_TAVANI=yok`, `SITE_SAGLAMA=1`; `main` ve `kota-defteri` yazar.
- `guncelle-aylik.yml` (Monthly): 06:23 TSİ + 09:03 / 21:08 TSİ yakalama + manuel; `RESMI_TOPLAM_ISTEK_SINIRI=40`, `GUNLUK_ISTEK_TAVANI=yok`, `TUTMA_UYUSMAZLIK=evet`, `SITE_SAGLAMA=1`; `main` ve `kota-defteri` yazar.
- `gunluk.yml` (Yalnız resmî Cuma ve Bayram hutbesi): normal haftada Perşembe 18:00 – Cuma 09:00 TSİ arası saatte bir — saatlik koşullu denemeler (`0 15-23 * * 4`, `0 0,1,3-5 * * 5`; Perşembe günü yarınki Cuma'nın hutbesini arar), Cuma 05:00 TSİ (`0 2 * * 5`, ana kontrol) ve Cuma 09:00 TSİ (`0 6 * * 5`, koşullu yeniden deneme; `scripts/hutbe-kontrol.mjs` yayındaki `docs/v1/gunluk.json` kaydını doğrulayıp geçerliyse kurulum/test/ağ olmadan erken çıkar) + `docs/v1/dini-gunler.json` kaynaklı 2027 Bayram 1. Gün cronları (`09.03.2027` Ramazan Bayramı, `16.05.2027` Kurban Bayramı; `gecerliOlduguSon: 2027-12-31`, 2028 resmî takvimi yayımlanınca güncellenmelidir) + manuel `workflow_dispatch`. Yalnız resmî Diyanet hutbesini (`dinhizmetleri.diyanet.gov.tr`, `--yalniz-hutbe`) günceller, eski günlük arşivi korur; aynı güne denk gelen Cuma ve Bayram hutbeleri birbirini ezmez; web proxy, Awqat `DailyContent`, `AWQAT_*` secret'ları ve `kota-defteri` kullanmaz; `environment: awqat-uretim` yalnızca belgelenmiş `main` dal koruma bağımlılığı nedeniyle korunmuştur (uzak ortam kuralları çevrimdışı doğrulanamaz). (Ayet, hadis ve dua mobil yerel kütüphanelerden sağlanır.)
- `kota-oku.yml`: yalnız manuel (`kota` | `teshis`), yalnız `kota-defteri` dalına yazar (`main`'e yazmaz).
- **Concurrency:** Yukarıdaki **4 veri/kota işi** ortak `veri-guncelleme` grubundadır (`cancel-in-progress: false`).
- `offline-tests.yml` (`veri-guncelleme` grubu **dışında**): `pull_request` (`branches: [develop, main, 'feature/**']`, `paths: ['scripts/**', 'test/**', 'eslesme/**', 'config/**', '.github/workflows/**']`), `contents: read`, secret/environment yoktur.
- `AWQAT_EMAIL` / `AWQAT_PASSWORD` yalnızca `awqat-uretim` GitHub ortamındadır.

### guncelle-aylik.yml — otomatik uyuşmazlık iyileştirme (D25, 11 Aralık 2026)
- Zamanlama, concurrency (`veri-guncelleme`) ve 40 HTTP tavanı değişmedi. Monthly D12 ile durursa ve uyuşmazlık ≤2 ilçe/1 vakit/≤1 dk ise aynı çalışma içinde: olay defteri (`kota-defteri/uyusmazlik.json`) → kota kapıları + HTTP payı (2×ilçe+2) → rezervasyon + RECOVERY_IN_PROGRESS dala push → DateRange (yalnız o ilçeler) → Monthly yeniden doğrulama → D12 yeniden → normal yayın.
- Yayın sonrası `uyusmazlik-kapat.mjs`: yayın commit'i varsa PUBLISHED (özet `AUTO_RECOVERY_SUCCESS`), yoksa RECOVERY_FAILED; ardından defter yeniden kaydedilir.
- Özet alanları: kontrol edilen, uyuşmazlık bulunan, otomatik iyileştirilen, bekleyen, başarısız, ek API (DateRange/Monthly), nihai doğrulama, yayın.
- Kurtarma ayrı workflow tetiklemez; elle `ilceler` girişi aynı yolu kullanır. Bekleyen (PENDING_QUOTA) olayların ilçeleri sonraki normal Monthly çalışmasında dilime öncelikli alınır; >1 dk ya da çok vakit/tarih farkı D12 altında bile otomatik yayınlanmaz.

### Operasyon olay yönetimi ve yayın bütünlüğü (13 Aralık 2026, Dogan onaylı kapsam)
- Mevcut workflow'lara adım eklendi (yeni workflow/zamanlanmış görev yok): yayın manifesti, yayın sonrası bütünlük denetimi ve güvenli kurtarma (yeni Diyanet isteği YOK; main'e ff-only, ≤3 deneme, sonra INSAN_KARARI), kalıcı olay defteri (`kota-defteri` dalında `olaylar.json`; atomik yazım, sürümlü, idempotent, bozuk defter sıfırlanmaz).
- Kota defteri eşzamanlı yazımda üç yönlü birleşir; birleşemezse `kota-guvenilmez.json` işareti canlı isteği durdurur (fail-closed).
- Ortak yayın kapsamı tek tabloda (`scripts/resmi/yayin-kapsam.mjs`); `publish-data.sh` ile parity testi. D32 sonrası aktif yayın kapsamı yalnızca Türkiye (`prayer`: `iller.json`, `ilceler/`, `vakitler/`, `meta.json` ve `daily`: `gunluk.json`) yollarıdır.

- Monthly yakalama (13 Aralık 2026): GitHub zamanlanmış çalıştırmaları bu depoda saatlerce gecikiyor/atlıyor (12 Ara 03:23Z çalışması 18:27Z'de başladı; 13 Ara çalışması 10 saatten fazla oluşmadı). Asıl cron (03:23Z) korunur; iki yakalama cron'u (06:03Z, 18:08Z) eklendi. `kontrol` işi kota defterinde (awqat.json) İstanbul gününe ait Monthly kaydı varsa zamanlanmış ek çalışmayı hiç başlatmaz; günde en çok bir Monthly, ek istek/Actions yok; fail-open, elle tetikleme etkilenmez.

## Önceki Claude rutinleri (arşiv kaydı; burada yeniden kurulmadı)
Türkiye saati: 08:35 Apple Developer/App Store Connect, 08:43 Play Console, 08:51 Gmail/Outlook, 11:37 Data pipeline, 12:47 iOS GitHub, Cuma 12:23 haftalık rapor. Son günlük rutinlerde başarısızlık raporlandı; neden doğrulanmadı. Mağaza erişimi ve yeni ChatGPT otomasyonları henüz kurulmadı.

## İzleme planı
Data son başarılı güncelleme, yarın kapsaması, ilçe eksikleri, HTTP hataları; Android/iOS CI sonucu, PR ve gerçek cihaz test durumu. Alarmda tarih, kaynak, etki ve öneri; secret veya kişisel veri yok. Başarısız veri güncellemesinde son iyi yayını koru. Manuel yayın veya yeniden çalıştırma için kullanıcı onayı. Otomasyon oluşturulmadan önce erişim, zamanlama ve teslim kanalı doğrulanır.

## Yurt dışı otomasyonlarının kalıcı olarak sonlandırılması (D32 — 15 Aralık 2026, Doğan)
Ezan Vakti namaz vakti veri operasyonu yalnızca Türkiye kapsamındadır. Yurt dışı operasyonu Doğan'ın kararıyla kalıcı olarak sonlandırılmıştır ve Doğan'ın yeni ve açık kararı olmadan yeniden başlatılamaz. Eski yurt dışı iş akışları (`yurtdisi-vakitler.yml`, `yurtdisi-katalog.yml`) devre dışı bırakılmış ve aktif depodan kaldırılmıştır. Türkiye otomasyonları (`guncelle.yml`, `guncelle-aylik.yml`, `gunluk.yml`, `kota-oku.yml`, `offline-tests.yml`) kesintisiz devam eder.
