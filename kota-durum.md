# Diyanet kota durumu

- Okuma: 2026-12-31T23:30:20.081Z (İstanbul günü 2027-01-01)
- Kaynak: Vakitleri doğrula (resmi — Monthly) #53055441683 (Monthly)
- API = Quota/My'nin okuma anındaki bildirimi · BELGE = resmî dokümantasyon · DEFTER = çalışma sonrası kendi sayımımız

| Kaynak | Dönem | Hizmet | Parametre | Sınır | Kullanılan | Kalan | Aşım | Yenilenme | Not |
|---|---|---|---|---|---|---|---|---|---|
| API | daily | DailyContent/Get (DailyContent) | (grup toplamı) | 15 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | sunucu 15, proje tavanı 10, etkin 10, D14 pay 1, açık rez 0, güvenli kalan 9 |
| API | daily | Place/City (Place/Cities) | (grup toplamı) | 15 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | sunucu 15, proje tavanı 10, etkin 10, D14 pay 1; 0 parametre satırı |
| API | daily | Place/CityDetail (Place/CityDetail) | (grup toplamı) | 10 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | sunucu 10, proje tavanı 10, etkin 10, D14 pay 1; 0 parametre satırı |
| API | daily | Place/Country (Place/Countries) | (grup toplamı) | 15 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | sunucu 15, proje tavanı 10, etkin 10, D14 pay 1, açık rez 0, güvenli kalan 9 |
| API | daily | Place/GetAllCities (Place/Cities (parametresiz)) | (grup toplamı) | 15 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | belirsiz/izin yok (güvenli kalan 0: Place/Cities: geçersiz parametre ()); sunucu 15, proje tavanı 10 |
| API | daily | Place/GetAllStates (Place/States (parametresiz)) | (grup toplamı) | 15 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | belirsiz/izin yok (güvenli kalan 0: Place/States: geçersiz parametre ()); sunucu 15, proje tavanı 10 |
| API | daily | Place/State (Place/States) | (grup toplamı) | 15 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | sunucu 15, proje tavanı 10, etkin 10, D14 pay 1; 0 parametre satırı |
| API | daily | PrayerTime/PrayerTimeDaily (PrayerTime/Daily) | (grup toplamı) | 15 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | sunucu 15, proje tavanı 10, etkin 10, D14 pay 1; 0 parametre satırı |
| API | daily | PrayerTime/PrayerTimeMonthly (PrayerTime/Monthly) | (grup toplamı) | 10 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | sunucu 10, proje tavanı 10, etkin 10, D14 pay 1; 0 parametre satırı |
| API | daily | PrayerTime/PrayerTimeWeekly (PrayerTime/Weekly) | (grup toplamı) | 10 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-01T23:59:59.999"} | sunucu 10, proje tavanı 10, etkin 10, D14 pay 1; 0 parametre satırı |
| API | weekly |  |  |  |  |  |  |  | liste boş (bu dönemde listelenen hizmet yok) |
| API | monthly | PrayerTime/PrayerTimeDateRange (PrayerTime/DateRange) | (grup toplamı) | 10 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-01-31T23:59:59.9999999"} | sunucu 10, proje tavanı 10, etkin 10, D14 pay 1; 0 parametre satırı |
| API | yearly | PrayerTime/PrayerTimeEid (PrayerTime/Eid) | (grup toplamı) | 365 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-12-31T23:59:59.999"} | sunucu 365, proje tavanı 10, etkin 10, D14 pay 1; 0 parametre satırı |
| API | yearly | PrayerTime/PrayerTimeRamadan (PrayerTime/Ramadan) | (grup toplamı) | 300 | 0 |  | 0 | {"bas":"2027-01-01T00:00:00","son":"2027-12-31T23:59:59.999"} | sunucu 300, proje tavanı 10, etkin 10, D14 pay 1; 0 parametre satırı |
| BELGE | her dönem | her hizmet | her parametre | 10 |  |  |  |  | D24: doğrulanmış günlük/aylık/yıllık dönemlerde proje tavanı 10 (sunucu daha düşükse düşük olan; tüm hizmetler günlük varsayılmaz) |
| BELGE | monthly | PrayerTime/DateRange | her yer | 10 |  |  |  |  | D24 R1: yer bazında aylık 10 (Quota/My + kota defteriyle birlikte uygulanır) |
| DEFTER | daily | PrayerTime/Monthly | (hizmet toplamı) |  | 30 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 16704 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 16706 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9927 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9928 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9929 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9930 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9931 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9932 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9933 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9934 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9935 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9936 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9937 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9938 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9939 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9940 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9941 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9942 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9943 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9944 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9946 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9947 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9948 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9949 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9950 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9951 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9952 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9953 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9954 |  | 1 |  |  |  |  |
| DEFTER | daily | PrayerTime/Monthly | 9955 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | (hizmet toplamı) |  | 30 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 16704 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 16706 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 9927 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 9928 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 9929 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 9930 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 9931 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 9932 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 9933 |  | 1 |  |  |  |  |
| DEFTER | monthly | PrayerTime/Monthly | 9934 |  | 1 |  |  |  |  |
| DEFTER | yearly | PrayerTime/Monthly | (hizmet toplamı) |  | 30 |  |  |  |  |
| DEFTER | | | +50 parametre satırı daha | | | | | | özet kısaltıldı |
