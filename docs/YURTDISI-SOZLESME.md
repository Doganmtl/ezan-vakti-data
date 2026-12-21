# Yurt Dışı Veri Sözleşmesi (`docs/v1/yurtdisi/`) — Faz 0

> **KALICI SONLANDIRMA KAYDI (15 Aralık 2026, Proje Sahibi Kararı — Doğan):** Ezan Vakti'nin yurt dışı namaz vakti operasyonu kalıcı olarak sonlandırılmış ve `docs/v1/yurtdisi/` alt ağacı aktif sistemden tamamen kaldırılmıştır. Ezan Vakti bundan sonra yalnızca Türkiye'nin 81 ili ve 973 ilçesi (869 fiziksel namaz vakti dosyası) için hizmet sunar. Bu belge yalnızca tarihsel denetim izi olarak değiştirilmeden korunmaktadır.

Bu belge, Diyanet Awqat Salah resmî API'si üzerinden yurt dışı ülke/eyalet/şehir kataloğu ile 365 günlük (`sozlesme: 2`) vakit dosyalarının üretim, doğrulama ve mobil tüketim kurallarını tanımlar.

> **Geriye Uyumluluk Kuralı:** Mevcut 869 Türkiye ilçesi (`docs/v1/iller.json`, `docs/v1/ilceler/`, `docs/v1/vakitler/`, `docs/v1/meta.json`, `docs/v1/gunluk.json`) ve `v1` okuyucuları bu genişlemeden **hiç etkilenmez**. Yurt dışı verileri tamamen ayrı `docs/v1/yurtdisi/` alt ağacında tutulur.

---

## 1. Dizin Yapısı (`docs/v1/yurtdisi/`)

```text
docs/v1/yurtdisi/
├── meta.json                  # Yurt dışı güncelleme zamanı, kapsanan ülke/şehir sayısı, hata/bekleyen sayaçları
├── ulkeler.json               # [{ "id": 13, "ad": "Almanya", "adYerel": "Deutschland", "iso2": "DE" }, ...]
├── eyaletler/
│   └── {countryId}.json       # [{ "id": 854, "ad": "Bavyera", "adYerel": "Bayern" }, ...]
├── sehirler/
│   └── {stateId}.json         # [{ "ad": "Münih", "adYerel": "München", "vakitIlceId": 11002, "tz": "Europe/Berlin" }, ...]
└── vakitler/
    └── {cityId}.json          # sozlesme: 2, kaynak.tur: "resmi-yillik", gunler içinde gün bazlı UTC ofseti (o)
```

---

## 2. Orijinal Yazım Kuralı (Unicode NFC)

1. Tüm resmî ülke, eyalet ve şehir adları **Unicode NFC** (`String.prototype.normalize("NFC")`) biçiminde saklanır.
2. Yerel harfler ve aksanlar (ör. `München`, `Zürich`, `Köln`, `Montréal`, `Malmö`, `Düsseldorf`, `Göttingen`, `Łódź`) **asla ASCII'ye indirgenmez veya bozulmaz**.
3. Kullanıcının klavyeden aksansız arama yapabilmesi için gereken sadeleştirilmiş arama anahtarı (`aramaAnahtari`) yalnızca arama/indeksleme katmanında anlık üretilir; kaynak JSON dosyalarındaki `ad` ve `adYerel` alanlarının üzerine yazılmaz.

---

## 3. Yakın Konum Eşleme ve Çapraz Saat Dilimi / DST Yasağı

Türkiye'deki `turkiye_ilceler.json` (`973 resmî ilçe → 869 vakitIlceId`) modeli yurt dışına aynı mantıkla taşınır:

1. Resmî Diyanet listesinde kendi `cityId`'si bulunan şehirler doğrudan kendi `vakitIlceId` kimliğine bağlanır.
2. Diyanet'te ayrı `cityId` kaydı bulunmayan bir yerleşim, yalnızca **aynı IANA saat dilimi (`tz`) VE aynı DST (yaz/kış saati) geçiş kuralına** sahip en yakın resmî Diyanet `vakitIlceId` kaydına bağlanır.
3. **Çapraz Saat Dilimi / Farklı DST Yasağı:** Coğrafi olarak çok daha yakın (ör. 5 km) olsa bile farklı bir IANA saat dilimindeki veya farklı DST kuralındaki bir şehre eşleme **kesinlikle reddedilir**. Aynı `tz` + DST kuralında azami mesafe içinde aday yoksa eşleme yapılmaz (`eslesti: false`).

---

## 4. Ofsetli (`o`) `sozlesme: 2` Vakit Formatı

Mevcut Türkiye `sozlesme: 2` dosyaları (`{ t, v, h? }`) bayt düzeyinde aynı kalır. Yurt dışı dosyalarında her gün kaydına opsiyonel `o` alanı eklenir:

```json
{
  "t": "08.03.2026",
  "v": ["06:08", "07:27", "13:19", "16:36", "19:11", "20:26"],
  "h": "19 Ramazan 1447",
  "o": -420
}
```

### Doğrulama Kuralları (`scripts/resmi/sozlesme2.mjs`)
- **`o` Türü ve Aralığı:** Dakika cinsinden tam sayı, **`-720` ile `+840`** aralığında (`UTC-12:00` .. `UTC+14:00`) ve **15 dakikanın katı** (`o % 15 === 0`). **Faz 1C.2:** Diyanet alanından alınmaz (Awqat `gregorianDateLongIso8601` İstanbul +03:00 taşır). Şehrin IANA `tz` saat diliminin o günün yerel öğlesindeki ofsetidir; vakitler buna göre kaydırılır (`scripts/resmi/yurtdisi-ofset.mjs`: güneş öğlesi tabanlı ham ofset, sapma/taban/gece yarısı kapıları). Yayın doğrulaması her günde `o === ianaOfset(tz, gün)` arar.
- **Dosya İçi Tutarlılık:** Bir vakit dosyasında ya hiçbir günde `o` yoktur (Türkiye `v1`/`v2`), ya da **tüm günlerde** `o` vardır (yurt dışı). Karışık (bazı günler var, bazı günler yok) dosya reddedilir.
- **DST Geçiş Tutarlılığı:** Tarih sırasına göre ardışık iki gün arasındaki `|o[i] - o[i-1]|` farkı yalnızca `0`, `30` veya `60` dakika olabilir; 366 günlük aralıkta en fazla `2` DST geçişine (ilkbahar ileri / sonbahar geri) izin verilir.
- **Kanonik Metin (`surum` SHA-256):**
  - `o === undefined` (Türkiye): `YYYY-MM-DD HH:MM HH:MM HH:MM HH:MM HH:MM HH:MM\n` *(mevcut hash ile %100 aynı)*.
  - `o !== undefined` (Yurt dışı): `YYYY-MM-DD HH:MM HH:MM HH:MM HH:MM HH:MM HH:MM o=<dakika>\n` *(herhangi bir günün ofseti değişirse `surum` hash'i de değişir)*.


### `vakit-meta.json` ve karantina (eklemeli alanlar, D24 kademeli çekim)

- `gun` (YYYY-MM-DD, İstanbul günü): sayaçların değerlendirildiği gün.
- Kesişimsiz bölüm: `toplamHedef = taze + karantinaSayisi + bekleyen`. `taze`: yenilemesi gelmemiş geçerli dosya; `karantinaSayisi`: taze olmayan ve aktif karantinadaki yer (varsa eski dosyası yayında kalır); `bekleyen`: sonraki çalışmada aday olan yer. `hazir` bölümden bağımsızdır (geçerli dosyası olan yer, `hazir ≥ taze`).
- `karantina`: `[{ id, kod, ilkRed, sonRed, deneme, sonrakiDeneme }]` (id ↑). Kodlar: `GECE_YARISI`, `SAPMA`, `TABAN`, `IANA`, `KONUM`, `TARIH`, `SAAT`, `TZ`, `DOGRULAMA` (geri çekilme 30 / 90 / 180+ gün) ve `HTTP` (7 gün). `gun < sonrakiDeneme` iken yer istenmez; başarılı çekim kaydı siler.
- İstemciler bu alanları yok sayabilir; karantina öncesi biçimde alanlar yoktur ve `karantinaSayisi` 0 sayılır.

---

## 5. D24 Uyumlu Katalog Çekim Stratejisi

- **Öncelikli Yol (Toplu — 3 İstek):** `GET /api/Place/Countries` → `GET /api/Place/GetAllStates` → `GET /api/Place/GetAllCities`.
- **Yedek Yol (Kademeli — D24 Kotalı):** Parametresiz toplu uçlar API tarafından desteklenmezse (404/405/501 veya sözleşmede yoksa) `GET /api/Place/States/{countryId}` ve `GET /api/Place/Cities/{stateId}` uçlarıyla, Faz 1 öncelikli ülke listesi (`scripts/yurtdisi-faz1-ulkeler.json`) üzerinden D24 parametre kotalarına (`10` / gün / parametre) uyarak kademeli çekilir.
- **Faz 0 Kuralı:** Faz 0 boyunca **hiçbir canlı API isteği atılmaz**; tüm akışlar çevrimdışı/mock birim testleriyle doğrulanır.
