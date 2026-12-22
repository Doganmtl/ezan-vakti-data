# Görev dağılımı — Ezan Vakti (Data · iOS · Android)

## Güncel çalışma modeli · D24/D32 (21 Aralık 2026)

| Rol | Sorumluluk |
|---|---|
| Doğan | Proje sahibi ve nihai karar mercii. Aktif uygulayıcı, kapsam, canlı API, secret, yayın ve birleştirme kararları görev bazında Doğan tarafından belirlenir. |
| Uygulama / Denetim Ajanları | Hiçbir yapay zekâ ajanına otomatik üretim, canlı API, GitHub yayın veya kalıcı depo sahipliği yetkisi tanınmaz. Her görev yalnızca Doğan'ın açıkça yetkilendirdiği kapsamda yürütülür; uygulama ile bağımsız denetim gerektiğinde ayrılır. |

Her depoda aynı anda tek yazar çalışır; eşzamanlı ve kontrolsüz yazma yapılmaz. Devirde temiz çalışma ağacı, son SHA, açık PR ve test durumları kaydedilir. Mevcut dallar ve geçmiş korunur. Mobil depolar Ocak 2027 dönemine kadar yerelde sürdürülür; merge ve yayın işlemleri Doğan onayı gerektirir. *(Tarihsel not: 27–28.11.2026 Android devir kaydı yalnız `ezan-vakti-android` deposundaki `CODEX-DEVIR.md` belgesindedir; Data deposunda ayrı kopyası yoktur.)*

## Tarihsel görev panosu (27.11.2026 dönem kaydı — aktif görev ataması değildir)
| # | Görev | iOS (tarihsel) | Android (tarihsel) | Bağımlılık |
|---|---|---|---|---|
| 1 | Resmî yıllık veri (sözleşme 2) | ✅ `0ecf05a` | ✅ `d7554b6` | — |
| 1b | Haftalık arka plan yenilemesi | ✅ `4a36ce9` | ✅ `34b64e8` | — |
| 2 | iOS Live Activity / Dynamic Island | ✅ `38d8fc2` | — | — |
| 3 | Android canlı sayaç ve bildirim | — | ✅ `dea1f96`, `1cc27fb` | — |
| 4 | Günlük içerik altyapısı (Arapça alanı, tarih, geçmiş) | ✅ `9149436` | ✅ `0dfd03c` | *(Tarihsel kayıt — 22.12.2026 kararıyla ayet/hadis/dua mobil yerel kütüphanededir; DailyContent üretimden çıkarıldı)* |
| 5 | Cuma hutbesi (hafta kuralı, arşiv) | ✅ `2f76158` | ✅ `fd31076` | Data `main` üzerinde `hutbeler` yayında |
| 6 | Yeni widget içerikleri | ⏳ *(tarihsel)* | PR #8 · cihaz testi açık | Sözleşme §6 |
| 7 | Takvimde gün seçimi | ⏳ *(tarihsel)* | PR #9 · cihaz testi açık | Sözleşme §7 |
| 8 | ~~Alternatif hesaplama yöntemleri~~ | ❌ kapsam dışı | ❌ kapsam dışı | Kullanıcı kararı 27.11.2026 |
| 9 | Türkçe odaklı arayüz | 🔧 `913ad57` *(tarihsel)* | PR #10 · dil ve hata mesajları, cihaz testi açık | — |
| 10 | iPad / Android tablet | ⏳ *(tarihsel)* | ⏳ *(tarihsel)* | — |
| 11 | Katlanabilir telefon (native) | — | ⏳ *(tarihsel)* | Tarihsel Android P1 notu (`ezan-vakti-android/CODEX-DEVIR.md`) |
| 12 | Paylaşım, favoriler, arşiv | ⏳ *(tarihsel)* | ⏳ *(tarihsel)* | Sözleşme §11 |
| 13 | Dinamik vakit arka planı (altyapı) | ⏳ *(tarihsel)* | ⏳ *(tarihsel)* | Sözleşme §12 |
| 14 | Performans ve regresyon | ⏳ *(tarihsel)* | ⏳ *(tarihsel)* | — |
| D | Data üretimi, Cuma hutbesi, kota defteri | Yalnız Doğan onayıyla | — | D24: DateRange yer/ay 10, hizmet+parametre 10, `Quota/My` kaynak; ortak günlük 100 yok; `DailyContent` üretimde kapalı, `gunluk.yml` yalnız resmî Cuma hutbesi; otomatik canlı API yetkisi yok |

Durum işaretleri: ❌ kapsam dışı (yapılmaz) · ✅ tamam (CI başarılı, gerçek cihaz testi yok) · ⏳ yapılacak · 🔧 sürüyor (sahip ve dal yazılır) · ⛔ engelli (neden yazılır).

## Depo kapsamı
Üç deponun tek karar mercii Doğan'dır; görev kapsamı ve yazma yetkisi her çalışma için ayrı belirlenir. Ortak sözleşmelerin (`FONKSIYON-SOZLESMESI.md`, `SOZLESME-2.md`, `test/vektorler/*`) asıl kaynağı `ezan-vakti-data` deposudur (`SOZLESME-2.md` ve `test/vektorler/*` yalnız Data deposunda bulunur).

## Devir teslim
Her depoda `DEVIR-TESLIM.md` aktif kapsam, dal, son commit, tamamlanan/yarım işler, CI/test durumu ve gerekli onayları kaydeder.

## Sözleşme değişiklikleri
| Tarih | Değişiklik | Etkilenen |
|---|---|---|
| 27.11.2026 | Fonksiyon sözleşmesi sürüm 1 | iOS, Android |
| 27.11.2026 | Sürüm 1.1: §8 alternatif hesaplama yöntemleri **kapsam dışı**; Diyanet tek resmî kaynak, üçüncü taraf yedek sağlayıcı kullanılmaz (11.12.2026 güncel karar); §9 dil çözümleme: desteklenmeyen telefon dilinde Türkçe | iOS, Android |

## Raporlama
Her ajan turu sonunda kendi raporunu kanıtlarıyla yazar (tamamlanan, commit, test, gerçek cihaz eksikleri, engeller); birleştirme ve onay kararı Doğan'a aittir.

