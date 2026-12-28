# Görev listesi — data

## 28 Aralık 2026 — Cuma hutbesi Perşembe akşamından (Claude, Dogan onaylı)
- Dal: `claude/hutbe-persembe-20261228`. Kabul: Perşembe 18:00 – Cuma 09:00 TSİ her saat bir deneme; yarınki Cuma'nın hutbesi yoksa çalışır, varsa erken çıkar; Bayram cronları değişmez.
- Risk: GitHub koşuları saatlerce geciktirebilir. Ortak `veri-guncelleme` grubunda bekleyen tek koşu tutulur; bir vakit koşusu sürerken ikinci vakit koşusu beklerse, o birkaç dakikada gelen hutbe denemesi bekleyeni iptal edebilir (nadir; vakit işleri günde birkaç kez yeniden çalışır).
- Açık: ilk gerçek Perşembe koşusu (31 Aralık 2026) izlenecek. Geri dönüş: PR için ayrı revert PR; veri dosyalarına dokunulmadı.

## 18 Aralık 2026 — günün içeriği çift tırnak regresyonu (ChatGPT, taslak)
- Dal: `codex/gunluk-cift-tirnak-regresyonu`. 18 Aralık koşularında DailyContent başarılı, dua biçim validasyonu reddetti; log yalnız önizleme içeriyor, tam ham veri yok.
- Kabul: çoklu dış tırnaklar güvenle soyulur, iç alıntılar ve kesmeler korunur, kesin olmayan iç hatalar yayın doğrulamasından geçmez. Mevcut 30 test + 6 yeni vektör (36/36) ve bağımsız günlük yayın testi (1/1) yerelde geçti; main arşivi de 36/36 geçti. Tam paket ve canlı doğrulama yapılmadı.
- Android/iOS ortak vektörleri ve uygulama kodu sonraki mobil güncellemede eşitlenmeli; JSON şeması değişmez. Risk: logda görünmeyen farklı iç tırnak hatası olursa kayıt yine reddedilir. Geri dönüş: PR kapatma veya ayrı revert; canlı veri değişmez. Develop üretimden geride; main'e yalnız bu düzeltme kullanıcı onayıyla taşınıyor.


## 14 Aralık 2026 — Run 49175114470 (ChatGPT, ayrı taslak)
- Kapsam: UTC/TRT test fixture ve alınmamış kota worktree'sinin kaydetme koruması; veri, doğrulama ve kota politikası değişmez.
- Kabul: TRT gece yarısı ve UTC ayrışması testleri, sahte dizin/gerçek eksik defter testleri, tüm offline suite. Tam suite ve merge kullanıcı onayı bekler; canlı istek ve tetikleme yok.
- Risk: gerçek bozuk defter hata vermeye devam eder; olay yönetimi kapsam genişletmesi bu göreve dahil değildir. Geri dönüş: taslak PR kapatılır; birleşirse ayrı revert PR, geçmiş yeniden yazılmaz.

## 13 Aralık 2026 — D29/D30 uyum (PR #122, taslak)
- Yapıldı: kendi ±60/yaz saati dönüşümü kaldırıldı (yurt dışı yalnız ham Awqat); site kapısı her gün birebir (tolerans/başka yıl yok, doğrulanamayan gün yayınlanmaz); `o` = günün gerçek ofseti, tahmini ofset kesin değil; ham imza + saat–ofset kapısı; üç ayrı sınıf (SITE/SITE_KAPSAM/SAGLAMA) + kesici; Türkiye'de site yalnız uyuşmazlık hakemi (D28 korunur); `gecersiz.json` sözleşmesi, üretici (kuru çalışma) ve ortak vektörler; denetim aracı. Test 486+.
- Açık (Dogan kararı): `docs/v1/gecersiz.json` yayını (28 kanıtlı hatalı dosya, aday liste raporlarda); 1.344 doğrulanamayan yaz saatli dosyanın politikası; Diyanet soru listesi gönderimi; #122 merge. Mobil okuyucu ve DST bir saatlik boşluk düzeltmesi mobil thread'de.

## 12 Aralık 2026 — D28 (Monthly–DateRange uyuşmazlığı tutma [genişletildi], yayın çakışması, kalıcı kota)
- Yapıldı: dakika-tutma modülü + guncelle.mjs entegrasyonu, publish-data.sh ff-only senkronu, K00 kota temizliği, testler, belgeler.
- Açık: ilk gerçek Monthly koşusunda `monthly-tutulan.json` oluşumu ve Actions özeti izlenecek; 95 kayıp yurt dışı çekimi zamanlanmış koşuyla yeniden çekilecek (canlı API elle tetiklenmez).

## 11 Aralık 2026 — Otomatik uyuşmazlık iyileştirme (D25)
- Yapıldı: kayıt/uygunluk/olay defteri/kurtarma/kapanış, rapor alanları, 15 çevrimdışı test, belgeler. 9340 ve 9342 canlı düzeltildi (run 48875638096 + 48876448391).
- Açık: ilk gerçek otomatik kurtarma sonrası `kota-defteri` dalında `uyusmazlik.json` oluştuğu ve özetin Actions'ta göründüğü izlenecek; PENDING_QUOTA olayları ilçe dilime dönene dek bekler (zorla dilime alma yok, yayın doğrulayıcısının sıra kuralı korunur).

## 6 Aralık 2026 — BR/CN ulke-nufus çapa denetimi

- Owner: Claude Code; dal: `fix/br-cn-capa-denetimi` (main 1fa3f7e). Canlı API yok, workflow tetiklenmedi.
- [x] 332 BR/CN ulke-nufus çapası tarandı; 1 bariz yanlış (12546 QUXIAN ( SICHUAN )) sözlükle düzeltildi.
- Açık: 12430 BAOSHAN, 12405 YUANJIANG, 12537 QINGLONG belirsiz; ilk canlı çekimde TABAN verirse sözlüğe alınmalı.

## 6 Aralık 2026 — Yurt dışı vakit Run #5 çıkış 2 / TABAN çapaları (yerel commit)

- Owner: Claude Code; dal: `codex/yurtdisi-kismi-basari-capa` (origin/main 58d53b4 tabanlı); yalnız yerel commit — push, PR, merge, canlı Diyanet API, workflow yok.
- [x] Kısmi başarıda yayın çalışıyor mu: evet (58d53b4); çıkış 2 artık uyarı + yeşil.
- [x] 4 TABAN reddi: yanlış adaş çapası; 3'ü sözlük çapası, 1'i reddet. Simülasyon: gerçek konumla fark 0, sapma < 1 dk.
- [x] 7 ek açık yanlış çapa (BR 6, CN 1) + 14222 SALAMANCA (ES, Run 47574562246 TABAN) sözlükle düzeltildi; origin/main 43ca845 birleştirildi, vakit-meta çevrimdışı yenilendi (6 karantina düştü).
- Açık: `ulke-nufus` yöntemli çapaların (özellikle eyaleti ülkenin kendisi olan BR, CN) sistematik denetimi; parantezli eyalet ipucu (ör. "(S.P.)", "(SHANXI)") motorda kullanılmıyor. Main'e birleşirken vakit-meta.json çakışırsa main sürümü alınıp `node scripts/yurtdisi-vakit-meta-yenile.mjs --karantina-dus 12125,12128,12511,12514,14222` yeniden çalıştırılmalı (aksi hâlde Offline testler toplamHedef farkıyla durur).
- Geri dönüş: dal push edilmedi; `git branch -D codex/yurtdisi-kismi-basari-capa`.

## 5 Aralık 2026 — 207 ülke resmî katalog (yerel commit)

- Owner: Claude Code; dal: `feat/yurtdisi-207-ulke-resmi-katalog` (origin/main aad816e); yalnız yerel commit — push, PR, merge, canlı Diyanet API, workflow yok.
- [x] 6 siyasi sınır kaydının (29, 40, 108, 204, 205, 206) `onayGerekli` işareti kaldırıldı (Dogan onayı); süzgeçler aynen uygulanır.
- [x] Eşleme hattı 207 ülkeye genişletildi: Diyanet girdisi `config/yurtdisi-ulke-esleme.json`; GeoNames kapsamı `scripts/resmi/yurtdisi-ulke-kapsam.mjs` ile (Kırım/Ukrayna admin1, IL.WE → Filistin PS.WE, Kudüs = 281184, Ascension SH.01) motordan önce çakışmasız atanır; çıktı gerçek ISO koduna döner (Kudüs iso2 null).
- [x] Komşu kapısı fail-closed: kendi Diyanet kaydı çapasız büyük şehir komşu çapanın vaktini almaz, `kendi-diyanet-kaydi-capasiz` ile eşleşmesiz kalır (112 şehir; Faz 1'de 0).
- [x] `docs/v1/yurtdisi/resmi/` 207 ülke: 3.570 eyalet, 63.550 şehir; çapalı Diyanet 7.065 / 7.739 (eski 3.828; mevcut 3.828 çapa birebir aynı), eşleşmeyen 674; tüm kapılar 0. Faz 1'in 21 ülke dosyası değişmedi.
- [x] vakit-meta: toplamHedef 3.828 → 7.065, bekleyen 3.728 → 6.965; 100 vakit dosyasında yetim 0.
- Açık: 112 komşu nedeniyle bekletilen büyük şehir (ör. Shiyan, Sevastopol, Jalgaon, Cascavel) ve 674 çapasız Diyanet kaydı için sözlük (capa/reddet) çalışması; 21 dışındaki ülkelerde yerel dil adı (ja, ru, zh …) kuralı yok, adYerel GeoNames adıdır; yeni 3.237 hedefin vakit dosyaları D24 cron dilimleriyle üretilecek.
- Geri dönüş: dal push edilmedi; yerel commit `git branch -D` ile atılabilir.

## 5 Aralık 2026 — Yasal metin geri alma ve commit mesajı temizliği

- [x] `docs/gizlilik*.html` ve `docs/kullanim-kosullari.html` origin/main hâline geri alındı (Dogan kararı); eski üçüncü taraf sağlayıcı anlatımı bu dört dosyada v0.9.9 yasal güncellemesine kadar kalır.
- [x] Daldaki `[skip ci]` içeren commit mesajı yerelde yeniden yazıldı (push yok).
- [ ] v0.9.9 ile sürüm artırımlı gizlilik/kullanım koşulları güncellemesi (eski üçüncü taraf sağlayıcı kaldırma metni).

## 5 Aralık 2026 — Eyalet dışı adaş çapa düzeltmesi (8671, 8693, 8798)

- Owner: Claude Code; aynı dal, yalnız yerel commit (canlı API, push, PR yok).
- [x] Kök neden: ülke-nüfus çapası Diyanet eyaletini yok sayıp başka eyaletteki adaşa düşüyordu (Springfield MO, Verona NJ, Camden NJ); 15–37 dk güneş öğlesi kayması TABAN kapısında reddedildi. Ofset toleransı (round15, SAPMA_ESIK_DK 10) değiştirilmedi; doğru çalıştı.
- [x] Motor: `DIYANET_EYALET_ADMIN1` (DE 16, CA 3, US HI) + eyaleti çözülen kayıtta ülke-nüfus adaş reddi (`eyalet-uyumsuz-aday`, `admin1Kodu`); komşu kapısı eyalet içi.
- [x] Sözlük: OTTOWA→Ottawa KS, VERNON→Rockville CT, BUCKINGHAM/HULL (Gatineau QC), MEISSEN/MITTWEIDA/MARKNEUKIRCHEN (Sachsen), MUNDEN; ASBACH(LANZING) red.
- [x] Birim testi (sentetik + üretilen katalog) ve vakit-meta (3.828, karantina 0).
- Açık: COLUMBUS (MO), ELLENDALE (DE), MONROEVILLE (NJ), DUDENHOFEN (HE), HIRSAU, HORST, HEESSEN, WESTERHOLT, NEUKIRCHEN (NRW), GLADBACH (NRW), BLUMENTHAL çapasız; ASBACH(LANZING) gerekçeli red; WALDBROL (NIEDERSACHSEN) NRW kaydının tekrarı. Elle doğrulama gerekir.

## 5 Aralık 2026 — Yurt dışı tüm dünya temizliği ve eski üçüncü taraf sağlayıcı kaldırma (yerel commit)

- Owner: Claude Code; dal: `feat/yurtdisi-tum-dunya-temizlik` (origin/main tabanı); yalnız yerel commit — push, PR, merge, canlı Diyanet API, workflow yok (D24).
- [x] eski üçüncü taraf sağlayıcı/üçüncü taraf ayna: scripts, test, docs (gizlilik, kullanım koşulları), workflow ve varsayılan URL'lerden kaldırıldı; `VERI_KAYNAGI` varsayılanı `resmi`, `SOURCE_URL` yalnız loopback test sunucusu; eşleme alanı `eski üçüncü taraf sağlayıcı` → `v1`. 869 Türkiye vakit dosyası ve `scripts/resmi/kota.mjs` D24 kuralları değişmedi.
- [x] 207 ülke katalog altyapısı: `docs/v1/yurtdisi/ulkeler-tumu.json` (Diyanet ham listesi, git 5a1310c kaydından), `--yalniz-ulkeler` / `YALNIZ_ULKELER` (1 Place/Countries isteği), `kapsam=tumu` diskte 21 ülkelik liste varken 0 istekle atlanmaz, toplu GetAllStates/GetAllCities yalnız `--toplu` ile.
- [x] `config/yurtdisi-ulke-esleme.json`: 207 Diyanet ülkesi → ISO 3166-1 alpha-2 (+3166-2 alt bölge), CLDR 48 Türkçe ad, yerel ad; KKTC 6 ilçe, Filistin/İsrail/Kudüs, Kırım/Ukrayna ayrımı, 19 bağımlı bölge. `onayGerekli`: 29, 40, 108, 204, 205, 206.
- [x] Eşleme motoru: PPLX/PPLH/PPLQ/PPLW, düzeltme notu, Ct/Highway/WMATA, arrondissement/Kreis ve ülke dışı (Dhekelia, Vaduz) dışlanır; `config/yurtdisi-ad-sozlugu.json` (GeoNames kimliğine sabit ekzonim/yazım/tarihî ad çapaları, gerekçeli red ve yerel ad düzeltmeleri); DL ≤ 2 toleransı yalnız aynı eyalet admin1 + aynı tz + tek aday.
- [x] Yayın kapıları (hepsi 0, fail-closed): çapraz tz/DST, kırık vakitIlceId, bozuk ad (ə/ǝ, NFC, tamamı büyük harf, çöp, görünmez yön karakteri, BG/MK Kiril karışımı), KKTC güney/ilçe, komşu (kendi Diyanet kaydı olan ≥10.000 nüfuslu şehir komşuya bağlanamaz).
- [x] 21 ülke `docs/v1/yurtdisi/resmi/` yeniden üretildi: çapalanan Diyanet 3.691 → 3.839 / 4.164 (sözlük 146), komşu/bozuk ad 0; vakit-meta toplamHedef 3.839 / bekleyen 3.736 olarak yeniden hesaplandı.
- Kabul: `node --check` tüm scripts; `node --test test/*.test.mjs` geçici LF worktree'de yeşil; eski sağlayıcı referans taraması = 0.
- Açık (kullanıcı kararı): iOS/Android istemcileri hâlâ ayna yedeğini kullanıyor — yeni gizlilik metni istemciler güncellenmeden yayınlanmamalı; gizlilik sürümü/yürürlük tarihi artırılmadı; sözlükle yeni çapalanan vakitIlceId'lerin vakit dosyaları sonraki D24 cron dilimlerinde üretilecek; `onayGerekli` ülkeler.
- Geri dönüş: dal push edilmedi; yerel commit `git branch -D` ile atılabilir.

## 29 Kasım 2026 — D24 kurallar ve meta düzeltmesi

- Owner: Codex; dal: `codex/d24-kural-ve-meta-duzeltme`; hedef: `develop`, taslak PR; merge kullanıcı onayı bekler.
- [x] AGENTS/CLAUDE: kalıcı 10, bağımsız cityId, token süreleri/rotation, includeUnused, pilot yasağı ve mobil Actions bütçe kuralı.
- [x] Operasyon raporunda ortak tavan/kalan `yok`; sayısal tavan desteği korunur.
- [x] DateRange sayaçları Monthly diliminden korunur; ayrı Monthly özeti, yayın doğrulayıcısı ve rapor uyumu.
- Kabul: çevrimdışı 869/0 → Monthly 30/839 regresyonu, art arda Monthly ve DateRange geçişleri, sayısal/yok tavan, gerçek üretici/doğrulayıcı üzerinden küçük Monthly dilimi.
- Doğrulama: değişen `.mjs` dosyaları için `node --check`, `node --test test/*.test.mjs`, `node scripts/eslesme-dogrula.mjs`; tam yerel sonuçlar PR ve teslim raporunda.
- Windows test ortamı: Git Bash PATH'te; workflow ve shell betikleri LF; geçici Git depolarında `core.autocrlf=false`. MSYS süreçleri sandbox tarafından engellenirse yalnız yerel testler sandbox dışında çalıştırılır. Test yardımcılarının yol ayıracı ve ani sonlandırma çıktısı Windows/POSIX farkını karşılar.
- Risk: kök sayaçları son çalışma kabul eden harici araçlar Monthly için `monthlyDogrulama` okumalıdır; mobil vakit dosyası biçimi değişmez, mobil CI yapılmaz. Mevcut yayın JSON'ları bu görevde yeniden üretilmez.
- Geri dönüş: merge öncesi taslak PR kapatılabilir; merge sonrası bu değişiklikler yeni bir geri alma PR'ı ile kaldırılır, geçmiş yeniden yazılmaz.
- PR #18 yalnız salt okunur incelendi: §11 Android 8 kapalı, Android 9+ şifreli yedek; açık ve çakışmasız (29.11.2026 kontrolü), merge edilmedi.

Durum: aşağıdaki işler planlandı; tamamlandı olarak işaretlenmemiştir. P0 kritik, P1 özellik, P2 tasarım/kalite. Her işte owner, branch, kabul kriteri, test sonucu ve PR kaydı eklenir.

- [ ] P0: Diyanet resmi API geçişi; izin alınmış (kullanıcı beyanı), sözleşme ve kimlik bilgileri doğrulanacak.
- [ ] P0: Veri tazeliği, offline/cache, konum ve saat dilimi, bildirim güvenilirliği; hata durumunda yanlış vakit göstermeme.
- [ ] P0: iOS Live Activity/Dynamic Island taşması.
- [ ] P1: Günlük esma, hadis, ayet: Arapça üstte Türkçe altta; doğrulanmış kaynak, sıralı havuz gerekirse; günlük widget ve haftalık Cuma hutbesi widget'ı; remote flags.
- ~~P1: Alternatif namaz hesaplama yöntemleri~~ — **kapsam dışı** (kullanıcı kararı 27.11.2026, D19). Diyanet tek resmî kaynak; üçüncü taraf ayna yedeği 5 Aralık 2026'da iptal edildi (hiçbir aşamada ayna yedeği yok).
- [ ] P1: Türkçe-only UI; çeviri kaynaklarını silmeden önce bağımlılık ve migration incelemesi. Takvimde herhangi bir gün seçilince vakit popup; onboarding gösterimi.
- [ ] P1: Favoriler/arşiv, dini içerik paylaşımı, vakte göre dinamik arka plan.
- [ ] P2: İslami motif/mimari temalı UI, yeni logo kataloğu ve kullanıcı seçimi, tablet/foldable.
- [ ] P2: Erişilebilirlik, performans, crash reporting ve senkronizasyon tasarımı; veri minimizasyonu, izin ve maliyet onayı.
- [ ] P0/P2: Birim/entegrasyon/UI testleri, gerçek cihaz regresyonu, lisans ve mağaza kontrolü.
Mevcut gelişmiş ezan/bildirim, namaz takibi ve kapalı Ramazan modu kullanıcı tarafından mevcut olarak bildirildi; yeniden yazma veya silme, önce kaynakta doğrula.

## Repository özel görevler
- [ ] DATA-01 Resmi Diyanet API sözleşmesini ve izin kapsamını doğrula; kimlik bilgileri yalnızca sunucu/Actions secrets; şema uyumluluğu ve gölge karşılaştırma.
- [ ] DATA-02 403/502, Mihalgazi 33292, veri yaşlanması ve eksik yarın verisi; son başarılı yayın ve ilçe bazlı kapsama kontrolü. Son iyi veriyi koru.
- [ ] DATA-03 Sahte kaynak testlerini genişlet; timeout, retry/backoff, rate limit, eksik gün, timezone, atomik yayın.
- [ ] DATA-04 Arapça/Türkçe doğrulanmış içerik havuzu, kaynak/izin ve remote flags; geriye uyumlu şema.

## Altyapı açık işleri
- [ ] ZIP restore testi; diğer remote dallar ve signing/secret yedek stratejisi.
- [ ] Android integration-test dalını sil (PR #3 kapalı, merge yok).
- [ ] Data koruması sonrası ilk scheduled run ve yayın doğrulaması.
- [ ] iOS manuel TestFlight main guard; kullanıcı onayıyla ayrı PR.
- [ ] Public/private geçişi ve GitHub Pages etkisi değerlendirmesi.

## API hazırlık dalı
- [x] DATA-03A Saf v1 doğrulama ve günlük kayıt koruma: 13/13 CI başarılı (45838210431).
- [ ] DATA-03B Sahte HTTP entegrasyonu, atomik yayın ve mobil kontrat testleri: DIYANET-GECIS.md.

- [x] DATA-03C Loopback HTTP ve dosya hata enjeksiyonu: 13/13 CI başarılı (45838210431).
- [x] DATA-03D İzole yayın scripti, staged snapshot kontrolü ve stale checkout koruması; 15/15 CI başarılı (45838451813). Üretim workflow bağlantısı ayrı onay gerektirir.

- [ ] DATA-03E Kimlik kümesi, ilçe timestamp, 400 günlük arşiv, prayer Git ve workflow ref/event/rerun guard; CI bekleniyor.

## 27 Kasım 2026 — onaylı 10 madde (Claude Code)
- [x] DATA-P1 publish-data.sh workflow bağlantısı (CI bekleniyor; üretim merge ayrı onay)
- [x] DATA-P2 dogrula.mjs kaldırıldı; sözleşme tabanlı adaptör + sahte testler
- [x] DATA-P3 kısmi yayın + sınıflandırma; %1 eşiği onay bekliyor (D06)
- [x] DATA-P4 kimlik eşleme tablosu + onaylı geçiş listesi
- [x] DATA-P5 offline testler ağ/yayından önce
- [x] DATA-P6 SOZLESME.md
- [ ] Gölge çalıştırma (canlı API, ayrı onay), resmi kimliklerin doldurulması, üretim etkinleştirme

## 27 Kasım 2026 (2) — ChatGPT değerlendirmesi sonrası
- [x] guncelle.mjs resmi kaynak modu (varsayılan ayna; onay + istek sınırı zorunlu), offline testli
- [x] D06 sınıfları ayrıldı (yedek / kisaKapsam / tukenmis / eksik / bilinenEksik); karar onay bekliyor (DECISIONS)
- [x] Belge çelişkileri için güvenli varsayılanlar (token 30 dk, kota 5/gün, toplam sınır zorunlu)
- [x] 3 ilçelik pilot betiği ve PILOT-PLANI.md (11 istek) — çalıştırılmadı
- [ ] Pilot (canlı API onayı), tam eşleme (83 istek), kota stratejisi, üretim etkinleştirme, merge

## 27 Kasım 2026 (6. tur)
- [x] PR #3 merge (f3b50cb) · [x] awqat-test / awqat-uretim Environment · [x] D06 A'+C (CI 95/95)
- [x] Tam eşleme (85 istek): 81/81 il, 868/869 ilçe; 9183 SUHUT ad farkı → tablo değişmedi
- [x] DateRange testi (5 istek): GEÇTİ, 365 gün
- [x] Resmi ad uyarlama kodu (47f2f9f)
- [x] KULLANICI: repository seviyesindeki AWQAT_EMAIL / AWQAT_PASSWORD secret'ları silindi (8. turda salt okuma ile doğrulandı)
- [x] Tam eşleme 85 istekle tekrarlanmadı: önceki 868 kayıt bütünlükle yeniden kuruldu + Şuhut 4 istek (8. tur)
- [ ] PR #2 develop→main (guncelle.yml çakışması PR #2 lehine), üretim etkinleştirme (awqat-uretim) — ayrı onay
- [ ] Veri geçerlilik politikası (mobil) ve kota artışı talebi — karar

## 27 Kasım 2026 (8. tur) — owner: Claude Code
- [x] G0 secret/Environment izolasyonu salt okuma ile doğrulandı; genel izolasyon testleri (workflow.test.mjs)
- [x] G1 main → feature normal merge (01067a1); guncelle.yml PR #2 sürümü; eski canlı betik geri gelmedi
- [x] G2 868 kayıt bütünlükle yeniden kuruldu (c35aa255…afc8b), Şuhut 4 istek (run 46004878195): 81 il / 869 ilçe, SUHUT → ŞUHUT (165a73e)
- [x] G3 PR #4 (stacked, draft): sözleşme 2, DateRange yıllık arşiv, Monthly doğrulama, oransal pay, ayrı yayın grupları, doğrulayıcı (CI 46008187596, 131 test)
- [ ] KARAR: D12 sistematik fark eşiği, D13 mobil v2 eşikleri, D11 arşiv yeri/izin
- [ ] ONAY: PR #2 → develop → main, PR #4 merge, üretim aktivasyonu (Plan A/B: URETIM-HAZIRLIK.md), branch protection uygulaması
- [x] ~~Quota/My grup → uç eşleşmesi (ucPlani ortak havuz)~~ — D23 ile kapandı; ortak havuz kaldırıldı
- [ ] Gerçek cihaz: 365 günlük dosya, 14 gün sonrası önbellek davranışı, v2 politikası (mobil kod değişikliği ayrı onay)

## 27 Kasım 2026 (9. tur) — owner: Claude Code
- [x] PR #2 → develop (563b741), PR #4 → develop (d349782), develop → main PR #5 (0115c53)
- [x] Plan A aktivasyon kodu: günlük 100 istek defteri, ilk çalışma kota tazeliği, toleranssız doğrulama hatası, öncelikli ilk dilim, ayrı DateRange/Monthly workflow'ları, operasyon özeti
- [ ] İlk kontrollü üretim çalışması (4 ilçe) — D23 (PR #19) sonrasında, elle tetikleme
- [ ] İlk yayın doğrulanınca: öncelik listesini kaldır, zamanlamayı aç (DateRange günlük, Monthly sonrasında), dilim 90
- [ ] (P2, mobil geliştirmeyi bekletmez) `veri` dalı + ruleset geçişi; offline-tests main hedefli PR'larda da çalışsın
- [ ] Mobil: sözleşme 2 okuyucuları, Live Activity, Android sayaç/bildirim, günlük içerik, hutbe, widget, takvim, hesaplama yöntemleri, Türkçe, tablet/katlanabilir, paylaşım, dinamik arka plan (ayrı draft PR'lar)

## 28 Kasım 2026 — Diyanet kota modeli (D23) — owner: Claude Code
- [x] Kök neden, dosya/satır envanteri, kayıtlı Quota/My kanıtı (`KOTA-ANALIZI.md`)
- [x] Servis + parametre + dönem kota defteri; operasyonel HTTP sınırı ayrı; bağımsız servisler; Q1–Q11 testleri (161/161)
- [ ] Kullanıcı onayı → PR #19 main
- [x] Kontrollü canlı teşhis (run 46126362363, 6 HTTP; KOTA-ANALIZI §0)
- [x] benefit parametre başına (remainingUse); hizmet toplamı geçici tedbir (`hizmetToplamSiniri`) — kapatma kullanıcı kararı
- [x] ~~DateRange üretimi 29.11–07.12 (artırılmış döneme yetişme)~~ — D24 ile geçersiz; yeni plan KOTA-ANALIZI §6
- [ ] Eşleme/test araçları (`eslesme-il`, `eslesme-esle`, `daterange-test`, `pilot`) yeniden kullanılacaksa `bosSinir` ve kota defteriyle güncellenecek
- [ ] Mobil: sözleşme 2 okuyucuları, Live Activity, Android sayaç/bildirim, günlük içerik, hutbe, widget, takvim, Türkçe, tablet/katlanabilir, paylaşım, dinamik arka plan (ayrı draft PR'lar)

- [x] Gizlilik politikası v2.0.0 (28.11.2026): `docs/gizlilik.html` yeniden yazıldı (30 madde, Türkçe, açık/koyu tema, yazdırılabilir, JS/çerez yok), v1 `docs/gizlilik-v1.html` arşivi, `test/gizlilik.test.mjs`. Açık: yürürlük tarihinin yayın günü yazılması, main'e alma (kullanıcı onayı), hukuki görüş.

## 28 Kasım 2026 — D24 kalıcı kota politikası — owner: Claude Code
- [x] Planlama 10; dönemsel parametre kotaları; parametre/hizmet aşım ayrımı; ortak günlük tavan isteğe bağlı; grup tavanları; testler 184/184
- [ ] Kullanıcı onayı → D24 PR develop + main (etkinleştirme)
- [ ] Kullanıcı onayı → zamanlama PR'ı (DateRange 3/gün, Monthly 1/gün)
- [ ] İlk toplama (≈ 3 gün) sonrası Pages doğrulaması (URETIM-HAZIRLIK kontrol listesi)
- [ ] Awqat DailyContent gerçek yanıt doğrulaması (ayrı onay; mevcut kaynak korunuyor)


## 4 Aralık 2026 — Yurt dışı Faz 1B

- [x] Codex; feat/yurtdisi-faz1b-resmi-esleme, origin/main 09530cf tabanlı (kullanıcı açık talimatı).
- [x] Saf motor + GeoNames CLI; 21 ülke/402 admin1/20715 yerleşim; 3210/4164 Diyanet çapası; 3192 doğrudan +17312 yakın, 211 eşleşmeyen.
- [x] Çapraz IANA/DST 0, kırık kimlik 0; 1074 korunan dosya ham hash eşit; 44 çıktı deterministik.
- [x] 36 script sözdizimi, 869 eşleme; yeni 13/13 ve detached LF tam paket 235/235; diff temiz.
- [ ] CY coğrafi kapsamı, 954 eşleşmeyen Diyanet, 69 çok adaylı çapa ve yakın-konum vakit farkları üretim/mobil bağlamadan önce ayrı incelenmeli.
- Kanıt/lisans/sınırlar/geri dönüş: docs/yurtdisi-faz1b-RAPOR.md. Ham dosyalar tmp altında; canlı API/push/PR/merge/CI yok.

- [ ] Geçici LF worktree temizliği: Codex primary-checkout koruması kaldırmayı engelledi; docs/yurtdisi-faz1b-RAPOR.md içindeki yol korunuyor.


## 4 Aralık 2026 — Yurt dışı Faz 1B.2 (veri kalitesi)

- [x] cities500 yalnız çapa havuzu + temkinli Diyanet ad varyantları: çapa 3210 → 3691 / 4164; eşleşmeyen yerleşim 211 → 203.
- [x] alternateNamesV2 akış süzgeci ile adYerel (NFC): München, Bayern, Wien, Nordrhein-Westfalen, Köln, Zürich.
- [x] KKTC countryId=1 fail-closed güney filtresi ve doğrulama kapısı (kktcGuneyIhlali 0).
- [ ] KKTC'nin 6 resmî ilçesi GeoNames admin1'de yok; ilçe düzeyi eyalet ataması ayrı karar ister. 473 Diyanet kaydı hâlâ çapasız (meta.eslesmeyenDiyanet).

## 4 Aralık 2026 — Yurt dışı Faz 1C (yıllık ofsetli vakit hattı, yerel)

- [x] `scripts/resmi/yurtdisi-vakit-motor.mjs`: 4.164 hedef, çapa öncelikli deterministik sıra, tazelik (son gün > bugün+130), ofsetli DateRange ayrıştırma (fail-closed), sözleşme 2 dosyası, `vakit-meta.json`.
- [x] `scripts/yurtdisi-vakit-cek.mjs`: `--limit/--ulke/--kuru-calis/--cikti-dizini`; 0 adayda Quota/My öncesi çıkış; D24 kota kapısı ve defterler; kotada güvenli duruş.
- [x] `.github/workflows/yurtdisi-vakitler.yml` yalnız `workflow_dispatch`; `publish-data.sh yurtdisi-vakit` + `yayin-dogrula.mjs` doğrulaması.
- [ ] Canlı ilk çalışma (önce `kuru_calis=true`), otomatik zamanlama ve mobil istemci tüketimi ayrı kullanıcı onayı ister.

## 4 Aralık 2026 — Yurt dışı Faz 1C.2 (ofset/DST düzeltmesi, yerel)

- [x] Pilot teşhisi: Awqat DateRange 365 günü şehir başına sabit taban ofsette verir (DST yok), gregorianDateLongIso8601 İstanbul +03:00; pilot dosyalarında o=180.
- [x] `scripts/resmi/yurtdisi-ofset.mjs`: gün bazlı güneş öğlesi → hamOfset (round15), IANA tz → o; kapılar: sapma >10 dk, tz ile fark ∉ {−60,0,+60}, gece yarısı taşması → dosya reddedilir; tzdata < 2026c → üretim/doğrulama durur.
- [x] Hedef kapsamı: yalnız resmi/meta.json çapalarında lat/lon/tz olan 3.691 vakitIlceId (473 kapsam dışı).
- [x] `yayin-dogrula.mjs`: her gün o === IANA ofseti; hedef kümesi çapalı katalog.
- [x] Hatalı 3 pilot dosyası (14096, 8856, 9060) silindi; vakit-meta sıfırlandı (hazır 0 / bekleyen 3.691).
- [ ] Yüksek enlem: yaz kaydırması yatsıyı 24:00 sonrasına taşıyan şehirler reddedilir; canlı çalışmada etkilenen şehir sayısı izlenmeli, gerekirse ayrı karar.
- [ ] GitHub Actions Node 24 tzdata sürümü 2026c+ olmalı; değilse çalışma fail-closed durur.

## 4 Aralık 2026 — Yurt dışı D24 kademeli cron ve karantina

- [x] `vakit-meta.json` eklemeli `gun`, `karantina`, `karantinaSayisi`; kesişimsiz bölüm taze + karantinaSayisi + bekleyen = toplamHedef.
- [x] Red sınıflandırması ve geri çekilme: GECE_YARISI/SAPMA/TABAN/IANA/… ve genel doğrulama 30/90/180 gün, geçici HTTP 7 gün; başarılı çekim kaydı siler; bozuk karantina → istek yok.
- [x] Bakım modu: tümü taze ya da aktif karantinadaysa `kapiKur` öncesi çıkış (0 giriş / 0 Quota / 0 DateRange).
- [x] `yayin-dogrula.mjs`: karantina ⊂ hedef kümesi; sayaçlar yayınlanan dosyalardan yeniden hesaplanır.
- [x] `yurtdisi-vakitler.yml`: 4 cron (01:47, 12:07, 14:53, 20:29 UTC), zamanlanmışta canlı/100 yer, elle varsayılan kuru, `timeout-minutes: 30`.
- [x] Testler: karantina akışı, HTTP 7 gün, sayaç kesişimsizliği, Avustralya DST ve Adelaide/Darwin yarım saat vektörleri, zamanlama aralığı.
- [ ] Dolum (~10 gün) sırasında karantina sayısı ve kodları izlenmeli; |lat| ≥ 55 olan 309 yerde gece yarısı redleri beklenir, gerekirse ayrı karar.


## 11 Aralık 2026 — Resmî Cuma hutbesi
- [ ] Resmî kaynak geçişi taslak dalı: HTML fixture ve tam çevrimdışı test, canlı HTML biçimi teyidi; eski arşiv bağlantılarını resmî kaynakla yeniden doğrula.
- [x] Cuma cron 05:00 TSİ (`0 2 * * 5`); workflow ve ilgili zamanlama testi güncellendi. Diğer slotlar korunuyor.
- [ ] 04:47 yurt dışı işiyle ortak concurrency etkisini doğrula; tam çevrimdışı testleri çalıştır.
- [ ] Aktif mobil yasal metinleri ve kaynak kayıtlarını geçişle eşitle; geçmiş yayımlanmış metinleri tarihsel kanıt olarak koru.

## 15 Aralık 2026 — Yurt dışı operasyonunun kalıcı olarak sonlandırılması (Yalnızca Türkiye)
- [x] Proje sahibi kararı (Doğan, 15 Aralık 2026): Yurt dışı namaz vakti operasyonu kalıcı olarak sonlandırıldı ve aktif sistemden kaldırıldı; hizmet kapsamı yalnızca Türkiye (81 il, 973 ilçe, 869 fiziksel vakit dosyası) olarak kesinleştirildi.
- [x] Canlı `yurtdisi-vakitler.yml` ve `yurtdisi-katalog.yml` GitHub Actions otomasyonları durduruldu (`disabled_manually`); yurt dışına özel veri dosyaları, betikler, araştırma altyapısı, workflow'lar ve testler aktif depodan kaldırıldı. Türkiye operasyonu ve geçmiş denetim kayıtları korundu.
